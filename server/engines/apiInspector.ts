import http from 'http';
import https from 'https';
import type {
  ApiEndpointObservation,
  ApiInspectionSummary,
  ApiStatusProbe,
  Finding,
} from '../../src/shared/types.js';
import { generateId } from '../security/crypto.js';
import { validateOutboundUrl } from '../security/ssrf.js';

interface SimpleResponse {
  status: number;
  headers: http.IncomingHttpHeaders;
  bodyText: string;
  durationMs: number;
}

async function pinnedApiRequest(
  rawUrl: string,
  options: {
    method: 'GET' | 'POST';
    headers?: Record<string, string>;
    body?: string;
    timeoutMs?: number;
    maxBytes?: number;
  },
): Promise<SimpleResponse> {
  const validation = await validateOutboundUrl(rawUrl);
  const { url, resolvedAddress, resolvedFamily } = validation;
  const isHttps = url.protocol === 'https:';
  const transport = isHttps ? https : http;
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  const port = url.port ? Number(url.port) : isHttps ? 443 : 80;
  const maxBytes = options.maxBytes ?? 512 * 1024;
  const timeoutMs = options.timeoutMs ?? 6000;
  const start = Date.now();

  return new Promise((resolve, reject) => {
    const req = transport.request(
      {
        hostname,
        port,
        path: `${url.pathname || '/'}${url.search || ''}`,
        method: options.method,
        servername: isHttps ? hostname : undefined,
        headers: {
          Host: url.host,
          'User-Agent': 'SYSTEMOPTIMA-API-Inspector/1.0 (+read-only)',
          Accept: 'application/json, text/plain, */*',
          Connection: 'close',
          ...(options.headers || {}),
          ...(options.body ? { 'Content-Length': String(Buffer.byteLength(options.body, 'utf8')) } : {}),
        },
        lookup: (_host, opts, cb) => {
          if (typeof opts === 'object' && opts !== null && (opts as { all?: boolean }).all) {
            cb(null, [{ address: resolvedAddress, family: resolvedFamily }]);
          } else {
            cb(null, resolvedAddress, resolvedFamily);
          }
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        let total = 0;
        let done = false;
        const finish = () => {
          if (!done) {
            done = true;
            resolve({
              status: res.statusCode ?? 0,
              headers: res.headers,
              bodyText: Buffer.concat(chunks).toString('utf8'),
              durationMs: Date.now() - start,
            });
          }
        };
        res.on('data', (chunk: Buffer) => {
          if (done) return;
          total += chunk.length;
          if (total > maxBytes) {
            chunks.push(chunk.subarray(0, Math.max(0, chunk.length - (total - maxBytes))));
            res.destroy();
            finish();
            return;
          }
          chunks.push(chunk);
        });
        res.on('end', finish);
        res.on('close', finish);
        res.on('error', (err) => {
          if (!done) reject(err);
        });
      },
    );
    req.setTimeout(timeoutMs, () => req.destroy(new Error(`Timeout after ${timeoutMs}ms`)));
    req.on('error', reject);
    if (options.body) req.write(options.body);
    req.end();
  });
}

function headerStr(headers: http.IncomingHttpHeaders, name: string): string | null {
  const val = headers[name.toLowerCase()];
  if (typeof val === 'string') return val;
  if (Array.isArray(val) && val.length > 0) return val.join(', ');
  return null;
}

function collectRateLimitHeaders(headers: http.IncomingHttpHeaders, out: Record<string, string>) {
  for (const [k, v] of Object.entries(headers)) {
    const lk = k.toLowerCase();
    if (lk.includes('ratelimit') || lk === 'retry-after') {
      out[lk] = Array.isArray(v) ? v.join(', ') : String(v ?? '');
    }
  }
}

export async function runApiInspection(params: {
  workspaceId: string;
  projectId: string;
  assessmentId: string;
  baseUrl: string;
  openApiUrl?: string | null;
  graphqlUrl?: string | null;
  bearerToken?: string;
}): Promise<{ summary: ApiInspectionSummary; findings: Finding[] }> {
  const now = new Date().toISOString();
  const baseValidation = await validateOutboundUrl(params.baseUrl);
  const origin = baseValidation.url.origin;
  const authHeaders: Record<string, string> = {};
  // Ephemeral token kept strictly in memory for this single authorized call, never logged or saved
  if (params.bearerToken && params.bearerToken.trim().length > 0) {
    authHeaders.Authorization = `Bearer ${params.bearerToken.trim()}`;
  }

  const endpoints: ApiEndpointObservation[] = [];
  const statusProbes: ApiStatusProbe[] = [];
  const rateLimitHeaders: Record<string, string> = {};
  const authSchemes: string[] = [];
  const warnings: string[] = [];

  let specUrl: string | null = null;
  let specFormat: string | null = null;
  let apiTitle: string | null = null;
  let apiVersion: string | null = null;

  // 1. Discover & parse OpenAPI/Swagger JSON spec
  const candidateSpecs = params.openApiUrl
    ? [params.openApiUrl]
    : [
        new URL('/openapi.json', origin).toString(),
        new URL('/swagger.json', origin).toString(),
        new URL('/v3/api-docs', origin).toString(),
        new URL('/api/openapi.json', origin).toString(),
      ];

  for (const candidate of candidateSpecs) {
    try {
      const resp = await pinnedApiRequest(candidate, { method: 'GET', headers: authHeaders, timeoutMs: 5000 });
      collectRateLimitHeaders(resp.headers, rateLimitHeaders);
      if (resp.status >= 200 && resp.status < 300) {
        const parsed = JSON.parse(resp.bodyText) as {
          openapi?: string;
          swagger?: string;
          info?: { title?: string; version?: string };
          paths?: Record<string, Record<string, { summary?: string; parameters?: unknown[]; security?: unknown[] }>>;
          components?: { securitySchemes?: Record<string, { type?: string; scheme?: string }> };
          securityDefinitions?: Record<string, { type?: string; scheme?: string }>;
          security?: unknown[];
        };
        if (parsed && (parsed.openapi || parsed.swagger) && parsed.paths) {
          specUrl = candidate;
          specFormat = parsed.openapi ? `OpenAPI ${parsed.openapi}` : `Swagger ${parsed.swagger}`;
          apiTitle = parsed.info?.title || null;
          apiVersion = parsed.info?.version || null;

          const globalSecurity = Boolean(parsed.security && parsed.security.length > 0);
          const schemes = parsed.components?.securitySchemes || parsed.securityDefinitions || {};
          for (const [key, def] of Object.entries(schemes)) {
            authSchemes.push(`${key} (${def.scheme || def.type || 'auth'})`);
          }

          const httpMethods = new Set(['get', 'post', 'put', 'patch', 'delete', 'options', 'head']);
          for (const [routePath, pathItem] of Object.entries(parsed.paths)) {
            if (!pathItem || typeof pathItem !== 'object') continue;
            for (const [method, op] of Object.entries(pathItem)) {
              if (!httpMethods.has(method.toLowerCase())) continue;
              const opSecurity = Array.isArray(op?.security) ? op.security.length > 0 : globalSecurity;
              endpoints.push({
                method: method.toUpperCase(),
                path: routePath,
                summary: typeof op?.summary === 'string' ? op.summary.slice(0, 120) : null,
                authRequired: opSecurity,
                parametersCount: Array.isArray(op?.parameters) ? op.parameters.length : 0,
                source: 'openapi',
              });
            }
          }
          break;
        }
      }
    } catch {
      // Spec not present or non-JSON; continue
    }
  }

  if (!specUrl) {
    warnings.push('No machine-readable OpenAPI/Swagger JSON specification was discovered at standard paths.');
  }

  // 2. Read-only GraphQL introspection probe (if requested or default path responds)
  let graphql: ApiInspectionSummary['graphql'] = null;
  const gqlEndpoint = params.graphqlUrl || null;
  if (gqlEndpoint) {
    try {
      const introspectionQuery = JSON.stringify({
        query: '{ __schema { queryType { name } mutationType { name } types { name } } }',
      });
      const resp = await pinnedApiRequest(gqlEndpoint, {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: introspectionQuery,
        timeoutMs: 6000,
      });
      collectRateLimitHeaders(resp.headers, rateLimitHeaders);
      const parsed = JSON.parse(resp.bodyText) as {
        data?: {
          __schema?: {
            queryType?: { name?: string };
            mutationType?: { name?: string };
            types?: { name?: string }[];
          };
        };
        errors?: { message?: string }[];
      };
      const schema = parsed?.data?.__schema;
      if (schema) {
        const types = (schema.types || []).map((t) => t.name || '').filter((n) => n && !n.startsWith('__'));
        graphql = {
          endpoint: gqlEndpoint,
          introspectionEnabled: true,
          queryType: schema.queryType?.name || null,
          mutationType: schema.mutationType?.name || null,
          typeCount: types.length,
          sampleTypes: types.slice(0, 12),
          error: null,
        };
        endpoints.push({
          method: 'POST',
          path: new URL(gqlEndpoint).pathname,
          summary: `GraphQL schema (${types.length} user types)`,
          authRequired: Boolean(params.bearerToken),
          parametersCount: 0,
          source: 'graphql',
        });
      } else {
        graphql = {
          endpoint: gqlEndpoint,
          introspectionEnabled: false,
          queryType: null,
          mutationType: null,
          typeCount: null,
          sampleTypes: [],
          error: parsed?.errors?.[0]?.message || `Introspection returned HTTP ${resp.status}.`,
        };
      }
    } catch (err) {
      graphql = {
        endpoint: gqlEndpoint,
        introspectionEnabled: false,
        queryType: null,
        mutationType: null,
        typeCount: null,
        sampleTypes: [],
        error: err instanceof Error ? err.message : 'GraphQL probe failed.',
      };
    }
  }

  // 3. Safe read-only GET probes against baseUrl + up to 5 parameter-free GET endpoints from OpenAPI
  const probeUrls = new Set<string>([params.baseUrl]);
  for (const ep of endpoints) {
    if (ep.method === 'GET' && !ep.path.includes('{') && probeUrls.size < 6) {
      try {
        probeUrls.add(new URL(ep.path, origin).toString());
      } catch {
        // skip invalid path
      }
    }
  }

  for (const urlStr of probeUrls) {
    try {
      const resp = await pinnedApiRequest(urlStr, {
        method: 'GET',
        headers: authHeaders,
        timeoutMs: 5000,
        maxBytes: 32 * 1024,
      });
      collectRateLimitHeaders(resp.headers, rateLimitHeaders);
      const rl =
        headerStr(resp.headers, 'x-ratelimit-limit') ||
        headerStr(resp.headers, 'ratelimit-limit') ||
        headerStr(resp.headers, 'retry-after');
      statusProbes.push({
        method: 'GET',
        url: urlStr,
        status: resp.status,
        durationMs: resp.durationMs,
        contentType: headerStr(resp.headers, 'content-type'),
        corsAllowOrigin: headerStr(resp.headers, 'access-control-allow-origin'),
        rateLimitHeader: rl,
        authChallenge: headerStr(resp.headers, 'www-authenticate'),
        error: null,
      });
    } catch (err) {
      statusProbes.push({
        method: 'GET',
        url: urlStr,
        status: null,
        durationMs: 0,
        contentType: null,
        corsAllowOrigin: null,
        rateLimitHeader: null,
        authChallenge: null,
        error: err instanceof Error ? err.message : 'Probe failed',
      });
    }
  }

  const summary: ApiInspectionSummary = {
    inspectedAt: now,
    targetUrl: params.baseUrl,
    specUrl,
    specFormat,
    apiTitle,
    apiVersion,
    endpointCount: endpoints.length,
    endpoints: endpoints.slice(0, 150),
    graphql,
    rateLimitHeaders,
    authSchemes,
    statusProbes,
    warnings,
  };

  // Generate real evidence-backed API findings
  const findings: Finding[] = [];
  let idx = 1;
  const add = (
    item: Omit<Finding, 'id' | 'code' | 'workspaceId' | 'projectId' | 'assessmentId' | 'createdAt' | 'updatedAt'>,
  ) => {
    findings.push({
      id: generateId('fnd'),
      code: `API-${String(idx++).padStart(3, '0')}`,
      workspaceId: params.workspaceId,
      projectId: params.projectId,
      assessmentId: params.assessmentId,
      createdAt: now,
      updatedAt: now,
      ...item,
    });
  };

  if (graphql?.introspectionEnabled) {
    add({
      title: 'GraphQL schema introspection is enabled',
      description: `Endpoint "${graphql.endpoint}" returned ${graphql.typeCount ?? 0} schema types to an unauthenticated/probe introspection query.`,
      severity: 'medium',
      category: 'api',
      file: graphql.endpoint,
      line: null,
      evidence: `queryType=${graphql.queryType || 'none'}, mutationType=${graphql.mutationType || 'none'}, types=${graphql.sampleTypes.join(', ')}`,
      rootCause: 'GraphQL introspection reveals internal types, queries, and mutations if left enabled in production.',
      remediation: 'Disable introspection in production or restrict it strictly to authorized internal environments.',
      confidence: 'high',
      verificationStatus: 'verified',
      engine: 'api-graphql-inspector',
      estimatedEffort: 'small',
      cwe: 'CWE-200',
      owasp: 'API9:2023 Improper Inventory Management',
      evidenceBasis: 'observed',
      howDetected: 'Read-only GraphQL __schema introspection query.',
      whyItMatters: 'Exposed schemas accelerate reconnaissance of sensitive mutations and hidden admin operations.',
      reproductionSteps: `POST ${graphql.endpoint} with {"query":"{ __schema { queryType { name } } }"}`,
      verifySteps: 'Re-run API inspection and confirm introspection returns disabled/error.',
    });
  }

  for (const probe of statusProbes) {
    if (probe.corsAllowOrigin === '*') {
      add({
        title: 'API returns wildcard CORS header (Access-Control-Allow-Origin: *)',
        description: `GET ${probe.url} responded with Access-Control-Allow-Origin: *.`,
        severity: 'medium',
        category: 'api',
        file: probe.url,
        line: null,
        evidence: `HTTP ${probe.status} | Access-Control-Allow-Origin: *`,
        rootCause: 'Wildcard origin allows any website to read API responses unless strictly public.',
        remediation: 'Restrict CORS origins to an explicit allowlist of trusted application origins.',
        confidence: 'high',
        verificationStatus: 'verified',
        engine: 'api-status-inspector',
        estimatedEffort: 'small',
        cwe: 'CWE-942',
        owasp: 'API8:2023 Security Misconfiguration',
        evidenceBasis: 'observed',
        howDetected: 'Read-only GET request header inspection.',
        whyItMatters: 'Permissive CORS weakens browser same-origin isolation for sensitive API responses.',
        verifySteps: 'Confirm Access-Control-Allow-Origin reflects only approved domains.',
      });
      break;
    }
  }

  if (Object.keys(rateLimitHeaders).length === 0 && statusProbes.some((p) => p.status !== null && p.status < 500)) {
    add({
      title: 'No rate-limit headers observed on inspected API endpoints',
      description: `None of the ${statusProbes.length} sampled probe(s) returned RateLimit, X-RateLimit-*, or Retry-After headers.`,
      severity: 'low',
      category: 'api',
      file: params.baseUrl,
      line: null,
      evidence: `Probed ${statusProbes.length} endpoint(s); 0 rate-limit headers observed.`,
      rootCause: 'Rate limiting may be absent or configured silently without standard client-facing headers.',
      remediation: 'Enforce per-IP/per-account rate limits and return standard RateLimit headers with HTTP 429 on throttling.',
      confidence: 'low',
      verificationStatus: 'needs_review',
      engine: 'api-status-inspector',
      estimatedEffort: 'medium',
      owasp: 'API4:2023 Unrestricted Resource Consumption',
      evidenceBasis: 'inferred',
      howDetected: 'Header inspection across safe read-only GET probes.',
      whyItMatters: 'Without rate limiting, APIs are vulnerable to abuse, scraping, and resource exhaustion.',
      verifySteps: 'Add standard RateLimit headers and re-run API inspection.',
    });
  }

  const unauthSensitive = endpoints.filter(
    (e) =>
      e.source === 'openapi' &&
      !e.authRequired &&
      (e.method === 'DELETE' || e.method === 'POST' || e.method === 'PUT' || e.method === 'PATCH') &&
      /admin|user|billing|payment|secret|key|token|role/i.test(e.path),
  );
  if (unauthSensitive.length > 0) {
    add({
      title: `${unauthSensitive.length} mutating OpenAPI endpoint(s) declare no authentication requirement`,
      description: 'OpenAPI contract lists sensitive write/delete routes without security requirements.',
      severity: 'high',
      category: 'api',
      file: specUrl || params.baseUrl,
      line: null,
      evidence: unauthSensitive
        .slice(0, 8)
        .map((e) => `${e.method} ${e.path}`)
        .join(', '),
      rootCause: 'Missing global or operation-level security declarations in the OpenAPI schema.',
      remediation: 'Verify server-side auth enforcement and document security schemes accurately in OpenAPI.',
      confidence: 'medium',
      verificationStatus: 'needs_review',
      engine: 'api-contract-inspector',
      estimatedEffort: 'medium',
      cwe: 'CWE-306',
      owasp: 'API2:2023 Broken Authentication',
      evidenceBasis: 'inferred',
      howDetected: 'OpenAPI contract inspection of security declarations.',
      whyItMatters: 'Unprotected write/admin endpoints risk unauthorized state changes or data loss.',
      verifySteps: 'Confirm endpoints require valid auth and update the OpenAPI security specification.',
    });
  }

  return { summary, findings };
}
