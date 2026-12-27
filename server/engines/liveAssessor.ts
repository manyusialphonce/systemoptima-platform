import dns from 'dns/promises';
import http from 'http';
import https from 'https';
import tls from 'tls';
import type {
  AccessibilityCheckSummary,
  BrokenLinkCheck,
  CookieSecurityCheck,
  DnsResolutionInfo,
  EndpointCheck,
  Finding,
  FindingSeverity,
  HeaderCheck,
  LiveCheckSummary,
  RedirectHop,
  RequestTimingBreakdown,
  ResourceBreakdown,
  SampledResource,
  SeoMetadataInfo,
  TlsInfo,
  VisualArtifact,
} from '../../src/shared/types.js';
import { APP_CONFIG } from '../config.js';
import { generateId } from '../security/crypto.js';
import { validateOutboundUrl, type SafeUrlValidationResult } from '../security/ssrf.js';
import { runBrowserInspection } from './browserInspector.js';

const SECURITY_HEADER_POLICIES: {
  name: string;
  recommendation: string;
  severityIfMissing: FindingSeverity;
  cwe: string;
  owasp: string;
}[] = [
  {
    name: 'strict-transport-security',
    recommendation: 'Set Strict-Transport-Security: max-age=31536000; includeSubDomains to enforce HTTPS.',
    severityIfMissing: 'medium',
    cwe: 'CWE-319',
    owasp: 'A02:2021 Cryptographic Failures',
  },
  {
    name: 'content-security-policy',
    recommendation: 'Define a Content-Security-Policy restricting script, style, and connect sources to reduce XSS risk.',
    severityIfMissing: 'medium',
    cwe: 'CWE-693',
    owasp: 'A05:2021 Security Misconfiguration',
  },
  {
    name: 'x-content-type-options',
    recommendation: 'Set X-Content-Type-Options: nosniff to prevent MIME-type confusion attacks.',
    severityIfMissing: 'low',
    cwe: 'CWE-16',
    owasp: 'A05:2021 Security Misconfiguration',
  },
  {
    name: 'x-frame-options',
    recommendation: 'Set X-Frame-Options: DENY or SAMEORIGIN (or CSP frame-ancestors) to guard against clickjacking.',
    severityIfMissing: 'low',
    cwe: 'CWE-1021',
    owasp: 'A05:2021 Security Misconfiguration',
  },
  {
    name: 'referrer-policy',
    recommendation: 'Set Referrer-Policy: strict-origin-when-cross-origin to avoid leaking full URLs cross-origin.',
    severityIfMissing: 'info',
    cwe: 'CWE-200',
    owasp: 'A05:2021 Security Misconfiguration',
  },
  {
    name: 'permissions-policy',
    recommendation: 'Set Permissions-Policy to explicitly disable unused browser capabilities (camera, geolocation, etc.).',
    severityIfMissing: 'info',
    cwe: 'CWE-693',
    owasp: 'A05:2021 Security Misconfiguration',
  },
];

interface PinnedResponse {
  status: number;
  statusText: string;
  headers: http.IncomingHttpHeaders;
  bodyText: string;
  timings: {
    tcpMs: number | null;
    tlsMs: number | null;
    ttfbMs: number | null;
    transferMs: number | null;
    totalMs: number;
  };
}

function getHeaderString(headers: http.IncomingHttpHeaders, name: string): string | null {
  const val = headers[name.toLowerCase()];
  if (typeof val === 'string') return val;
  if (Array.isArray(val) && val.length > 0) return val.join(', ');
  return null;
}

function msSince(start: bigint): number {
  return Math.max(0, Math.round(Number(process.hrtime.bigint() - start) / 1e6));
}

/**
 * Performs a read-only HTTP/HTTPS request strictly pinned to the already-validated
 * public IP address (zero second DNS lookup), eliminating DNS-rebinding TOCTOU windows.
 * Records high-resolution TCP, TLS, TTFB, and transfer phase timings.
 */
async function pinnedHttpRequest(
  validation: SafeUrlValidationResult,
  options: {
    method: 'GET' | 'HEAD';
    timeoutMs: number;
    maxBytes: number;
    accept?: string;
    signal?: AbortSignal;
  },
): Promise<PinnedResponse> {
  const { url, resolvedAddress, resolvedFamily } = validation;
  const isHttps = url.protocol === 'https:';
  const transport = isHttps ? https : http;
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  const port = url.port ? Number(url.port) : isHttps ? 443 : 80;

  return new Promise((resolve, reject) => {
    let settled = false;
    const tStart = process.hrtime.bigint();
    let tConnect: bigint | null = null;
    let tSecure: bigint | null = null;
    let tFirstByte: bigint | null = null;

    const finishErr = (err: Error) => {
      if (!settled) {
        settled = true;
        reject(err);
      }
    };

    if (options.signal?.aborted) {
      finishErr(new Error('Request cancelled by user.'));
      return;
    }

    const req = transport.request(
      {
        hostname,
        port,
        path: `${url.pathname || '/'}${url.search || ''}`,
        method: options.method,
        servername: isHttps ? hostname : undefined,
        headers: {
          Host: url.host,
          'User-Agent': 'SYSTEMOPTIMA-SafeCheck/2.0 (+read-only)',
          Accept: options.accept || '*/*',
          Connection: 'close',
        },
        lookup: (_host, opts, callback) => {
          if (typeof opts === 'object' && opts !== null && (opts as { all?: boolean }).all) {
            callback(null, [{ address: resolvedAddress, family: resolvedFamily }]);
          } else {
            callback(null, resolvedAddress, resolvedFamily);
          }
        },
      },
      (res) => {
        tFirstByte = process.hrtime.bigint();
        const status = res.statusCode ?? 0;
        const statusText = res.statusMessage || '';
        const headers = res.headers;

        const buildTimings = () => {
          const totalMs = msSince(tStart);
          const tcpMs = tConnect ? Math.max(0, Math.round(Number(tConnect - tStart) / 1e6)) : null;
          const tlsMs =
            isHttps && tConnect && tSecure
              ? Math.max(0, Math.round(Number(tSecure - tConnect) / 1e6))
              : null;
          const ttfbMs = tFirstByte
            ? Math.max(0, Math.round(Number(tFirstByte - (tSecure ?? tConnect ?? tStart)) / 1e6))
            : null;
          const transferMs = tFirstByte ? msSince(tFirstByte) : null;
          return { tcpMs, tlsMs, ttfbMs, transferMs, totalMs };
        };

        if (options.method === 'HEAD' || options.maxBytes <= 0) {
          res.resume();
          if (!settled) {
            settled = true;
            resolve({ status, statusText, headers, bodyText: '', timings: buildTimings() });
          }
          return;
        }

        const chunks: Buffer[] = [];
        let total = 0;
        let done = false;
        const complete = () => {
          if (!done && !settled) {
            done = true;
            settled = true;
            resolve({
              status,
              statusText,
              headers,
              bodyText: Buffer.concat(chunks).toString('utf8'),
              timings: buildTimings(),
            });
          }
        };

        res.on('data', (chunk: Buffer) => {
          if (done) return;
          total += chunk.length;
          if (total > options.maxBytes) {
            chunks.push(chunk.subarray(0, Math.max(0, chunk.length - (total - options.maxBytes))));
            res.destroy();
            complete();
            return;
          }
          chunks.push(chunk);
        });
        res.on('end', complete);
        res.on('close', complete);
        res.on('error', (err) => {
          if (done) return;
          finishErr(err);
        });
      },
    );

    req.on('socket', (socket) => {
      socket.once('connect', () => {
        tConnect = process.hrtime.bigint();
      });
      if (isHttps) {
        socket.once('secureConnect', () => {
          tSecure = process.hrtime.bigint();
        });
      }
    });

    const onAbort = () => {
      req.destroy(new Error('Request cancelled by user.'));
    };
    options.signal?.addEventListener('abort', onAbort, { once: true });
    req.on('close', () => options.signal?.removeEventListener('abort', onAbort));

    req.setTimeout(options.timeoutMs, () => {
      req.destroy(new Error(`Request timed out after ${options.timeoutMs}ms.`));
    });
    req.on('error', (err) => finishErr(err));
    req.end();
  });
}

async function resolveDnsInfo(hostname: string): Promise<DnsResolutionInfo> {
  const start = process.hrtime.bigint();
  const cleanHost = hostname.replace(/^\[|\]$/g, '');
  let ipv4: string[] = [];
  let ipv6: string[] = [];
  let error: string | null = null;
  try {
    const [v4, v6] = await Promise.allSettled([
      dns.resolve4(cleanHost),
      dns.resolve6(cleanHost),
    ]);
    if (v4.status === 'fulfilled') ipv4 = v4.value.slice(0, 8);
    if (v6.status === 'fulfilled') ipv6 = v6.value.slice(0, 8);
    if (ipv4.length === 0 && ipv6.length === 0) {
      const lookup = await dns.lookup(cleanHost, { all: true });
      for (const entry of lookup) {
        if (entry.family === 4 && ipv4.length < 8) ipv4.push(entry.address);
        if (entry.family === 6 && ipv6.length < 8) ipv6.push(entry.address);
      }
    }
  } catch (err) {
    error = err instanceof Error ? err.message : 'DNS lookup failed';
  }
  return {
    host: cleanHost,
    ipv4,
    ipv6,
    durationMs: msSince(start),
    error,
  };
}

async function inspectTlsCertificate(
  validation: SafeUrlValidationResult,
  port: number,
): Promise<TlsInfo> {
  const hostname = validation.url.hostname.replace(/^\[|\]$/g, '');
  return new Promise((resolve) => {
    const timeout = setTimeout(() => {
      resolve({
        protocol: null,
        authorized: false,
        authorizationError: 'TLS handshake timed out',
        issuer: null,
        subject: null,
        validFrom: null,
        validTo: null,
        daysRemaining: null,
      });
    }, 5000);

    try {
      const socket = tls.connect(
        {
          host: validation.resolvedAddress,
          port,
          servername: hostname,
          rejectUnauthorized: false, // Read-only cert inspection to report expired/invalid certs accurately
        },
        () => {
          clearTimeout(timeout);
          const cert = socket.getPeerCertificate();
          const validTo = cert?.valid_to ? new Date(cert.valid_to) : null;
          const daysRemaining = validTo
            ? Math.floor((validTo.getTime() - Date.now()) / (1000 * 60 * 60 * 24))
            : null;
          const issuerParts = cert?.issuer
            ? [cert.issuer.O, cert.issuer.CN].filter(Boolean).join(' · ')
            : null;
          const rawSubjectCn = cert?.subject?.CN;
          const subjectParts = Array.isArray(rawSubjectCn)
            ? rawSubjectCn.join(', ')
            : rawSubjectCn || null;

          resolve({
            protocol: socket.getProtocol() || null,
            authorized: socket.authorized,
            authorizationError: socket.authorizationError ? String(socket.authorizationError) : null,
            issuer: issuerParts || null,
            subject: subjectParts,
            validFrom: cert?.valid_from || null,
            validTo: cert?.valid_to || null,
            daysRemaining,
          });
          socket.end();
        },
      );

      socket.on('error', (err) => {
        clearTimeout(timeout);
        resolve({
          protocol: null,
          authorized: false,
          authorizationError: err.message,
          issuer: null,
          subject: null,
          validFrom: null,
          validTo: null,
          daysRemaining: null,
        });
      });
    } catch (err) {
      clearTimeout(timeout);
      resolve({
        protocol: null,
        authorized: false,
        authorizationError: err instanceof Error ? err.message : 'TLS inspection failed',
        issuer: null,
        subject: null,
        validFrom: null,
        validTo: null,
        daysRemaining: null,
      });
    }
  });
}

export function auditSetCookieHeaders(rawCookies: string[] | string | undefined, isHttps: boolean): CookieSecurityCheck[] {
  const list = Array.isArray(rawCookies) ? rawCookies : rawCookies ? [rawCookies] : [];
  return list.slice(0, 20).map((header) => {
    const parts = header.split(';').map((p) => p.trim());
    const namePart = parts[0] || '';
    const name = namePart.split('=')[0]?.trim() || 'unnamed';
    const lowerAttrs = parts.slice(1).map((p) => p.toLowerCase());
    const secure = lowerAttrs.includes('secure');
    const httpOnly = lowerAttrs.includes('httponly');
    const sameSiteAttr = parts.slice(1).find((p) => /^samesite=/i.test(p));
    const sameSite = sameSiteAttr ? sameSiteAttr.split('=')[1]?.trim() || null : null;
    const issues: string[] = [];
    if (isHttps && !secure) issues.push('Missing Secure flag on HTTPS response');
    if (!httpOnly) issues.push('Missing HttpOnly flag');
    if (!sameSite) issues.push('Missing SameSite attribute');
    else if (sameSite.toLowerCase() === 'none' && !secure) issues.push('SameSite=None requires Secure flag');
    return { name, secure, httpOnly, sameSite, issues };
  });
}

function getAttr(tag: string, attr: string): string | null {
  const re = new RegExp(`\\b${attr}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i');
  const m = tag.match(re);
  if (!m) return null;
  return (m[1] ?? m[2] ?? m[3] ?? '').trim();
}

function getMetaContent(html: string, nameOrProp: string): string | null {
  const metaTags = html.match(/<meta\b[^>]*>/gi) || [];
  const target = nameOrProp.toLowerCase();
  for (const tag of metaTags) {
    const name = getAttr(tag, 'name')?.toLowerCase();
    const prop = getAttr(tag, 'property')?.toLowerCase();
    if (name === target || prop === target) {
      const content = getAttr(tag, 'content');
      if (content) return content.slice(0, 300);
    }
  }
  return null;
}

export function extractSeoMetadata(
  html: string,
  pageTitle: string | null,
  hasRobotsTxt: boolean,
  hasSitemapXml: boolean,
  sitemapUrlCount: number | null,
): SeoMetadataInfo {
  const linkTags = html.match(/<link\b[^>]*>/gi) || [];
  let canonical: string | null = null;
  for (const tag of linkTags) {
    if ((getAttr(tag, 'rel') || '').toLowerCase().includes('canonical')) {
      canonical = getAttr(tag, 'href');
      break;
    }
  }
  const h1Count = (html.match(/<h1\b[^>]*>/gi) || []).length;
  return {
    title: pageTitle,
    metaDescription: getMetaContent(html, 'description'),
    canonical,
    robotsMeta: getMetaContent(html, 'robots'),
    ogTitle: getMetaContent(html, 'og:title'),
    ogDescription: getMetaContent(html, 'og:description'),
    ogImage: getMetaContent(html, 'og:image'),
    twitterCard: getMetaContent(html, 'twitter:card'),
    hasRobotsTxt,
    hasSitemapXml,
    sitemapUrlCount,
    h1Count,
  };
}

export function analyzeHtmlAccessibility(html: string): AccessibilityCheckSummary {
  const htmlTagMatch = html.match(/<html\b[^>]*>/i);
  const htmlLang = htmlTagMatch ? getAttr(htmlTagMatch[0], 'lang') : null;
  const hasViewportMeta = Boolean(getMetaContent(html, 'viewport'));

  const imgTags = html.match(/<img\b[^>]*>/gi) || [];
  let imagesMissingAlt = 0;
  for (const img of imgTags) {
    const hasAltAttr = /\balt\s*=/i.test(img);
    const ariaHidden = (getAttr(img, 'aria-hidden') || '').toLowerCase() === 'true';
    const role = (getAttr(img, 'role') || '').toLowerCase();
    if (!hasAltAttr && !ariaHidden && role !== 'presentation') {
      imagesMissingAlt += 1;
    }
  }

  // Labels wired by `for="id"`
  const labelForIds = new Set<string>();
  const labelMatches = html.match(/<label\b[^>]*>/gi) || [];
  for (const l of labelMatches) {
    const target = getAttr(l, 'for');
    if (target) labelForIds.add(target);
  }

  const inputTags = html.match(/<(?:input|select|textarea)\b[^>]*>/gi) || [];
  let inputsTotal = 0;
  let inputsMissingLabel = 0;
  for (const tag of inputTags) {
    const type = (getAttr(tag, 'type') || '').toLowerCase();
    if (type === 'hidden' || type === 'submit' || type === 'button' || type === 'reset') continue;
    inputsTotal += 1;
    const id = getAttr(tag, 'id');
    const hasLabel =
      Boolean(getAttr(tag, 'aria-label')) ||
      Boolean(getAttr(tag, 'aria-labelledby')) ||
      Boolean(getAttr(tag, 'title')) ||
      Boolean(id && labelForIds.has(id));
    if (!hasLabel) inputsMissingLabel += 1;
  }

  const buttonMatches = html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/gi);
  let buttonsMissingText = 0;
  for (const m of buttonMatches) {
    const attrs = m[1] || '';
    const inner = (m[2] || '').replace(/<[^>]+>/g, '').trim();
    const aria = getAttr(`<button ${attrs}>`, 'aria-label') || getAttr(`<button ${attrs}>`, 'title');
    if (!inner && !aria) buttonsMissingText += 1;
  }

  const anchorMatches = html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi);
  let linksMissingText = 0;
  for (const m of anchorMatches) {
    const attrs = m[1] || '';
    const innerHtml = m[2] || '';
    const innerText = innerHtml.replace(/<[^>]+>/g, '').trim();
    const imgAlt = /\balt\s*=\s*["'][^"']+["']/i.test(innerHtml);
    const aria = getAttr(`<a ${attrs}>`, 'aria-label') || getAttr(`<a ${attrs}>`, 'title');
    if (!innerText && !imgAlt && !aria) linksMissingText += 1;
  }

  const headingLevels = [...html.matchAll(/<h([1-6])\b[^>]*>/gi)].map((m) => Number(m[1]));
  let headingOrderIssues = 0;
  for (let i = 1; i < headingLevels.length; i += 1) {
    if (headingLevels[i] - headingLevels[i - 1] > 1) {
      headingOrderIssues += 1;
    }
  }

  const landmarkCount =
    (html.match(/<(?:main|nav|header|footer|aside)\b[^>]*>/gi) || []).length +
    (html.match(/\brole\s*=\s*["'](?:main|navigation|banner|contentinfo|complementary)["']/gi) || []).length;

  let checksPassed = 0;
  let checksFailed = 0;
  const checkBool = (ok: boolean) => {
    if (ok) checksPassed += 1;
    else checksFailed += 1;
  };
  checkBool(Boolean(htmlLang));
  checkBool(hasViewportMeta);
  checkBool(imagesMissingAlt === 0);
  checkBool(inputsMissingLabel === 0);
  checkBool(buttonsMissingText === 0);
  checkBool(linksMissingText === 0);
  checkBool(headingOrderIssues === 0);
  checkBool(landmarkCount > 0);

  return {
    htmlLang,
    hasViewportMeta,
    imagesTotal: imgTags.length,
    imagesMissingAlt,
    inputsTotal,
    inputsMissingLabel,
    buttonsMissingText,
    linksMissingText,
    headingOrderIssues,
    landmarkCount,
    checksPassed,
    checksFailed,
    basis: 'observed',
  };
}

function extractResourcesFromHtml(html: string, baseUrl: string): {
  scripts: number;
  stylesheets: number;
  images: number;
  fonts: number;
  totalInlineBytes: number;
  candidates: { url: string; kind: SampledResource['kind'] }[];
} {
  const candidates: { url: string; kind: SampledResource['kind'] }[] = [];
  const seen = new Set<string>();
  const addCandidate = (raw: string | null, kind: SampledResource['kind']) => {
    if (!raw || raw.startsWith('data:') || raw.startsWith('blob:')) return;
    try {
      const resolved = new URL(raw, baseUrl);
      if ((resolved.protocol === 'http:' || resolved.protocol === 'https:') && !seen.has(resolved.toString())) {
        seen.add(resolved.toString());
        candidates.push({ url: resolved.toString(), kind });
      }
    } catch {
      // skip invalid URL
    }
  };

  let scripts = 0;
  let inlineBytes = 0;
  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    scripts += 1;
    const src = getAttr(`<script ${m[1]}>`, 'src');
    if (src) addCandidate(src, 'script');
    else inlineBytes += Buffer.byteLength(m[2] || '', 'utf8');
  }

  let stylesheets = 0;
  let fonts = 0;
  for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
    const tag = m[0];
    const rel = (getAttr(tag, 'rel') || '').toLowerCase();
    const href = getAttr(tag, 'href');
    if (rel.includes('stylesheet')) {
      stylesheets += 1;
      addCandidate(href, 'stylesheet');
    } else if (rel.includes('preload') && (getAttr(tag, 'as') || '').toLowerCase() === 'font') {
      fonts += 1;
    }
  }
  for (const m of html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) {
    inlineBytes += Buffer.byteLength(m[1] || '', 'utf8');
    if (/@font-face/i.test(m[1] || '')) fonts += 1;
  }

  const imgTags = html.match(/<img\b[^>]*>/gi) || [];
  for (const tag of imgTags) {
    addCandidate(getAttr(tag, 'src'), 'image');
  }

  return { scripts, stylesheets, images: imgTags.length, fonts, totalInlineBytes: inlineBytes, candidates };
}

export interface LiveAssessmentOptions {
  checkExternalLinks?: boolean;
  runBrowserInspection?: boolean;
  signal?: AbortSignal;
  onProgress?: (stage: string, status: 'running' | 'completed' | 'skipped' | 'failed', detail?: string) => void;
}

export async function runLiveUrlAssessment(
  workspaceId: string,
  projectId: string,
  assessmentId: string,
  rawTargetUrl: string,
  options?: LiveAssessmentOptions,
): Promise<{ summary: LiveCheckSummary; findings: Finding[]; visualArtifacts: VisualArtifact[] }> {
  const errors: string[] = [];
  const redirectChain: RedirectHop[] = [];
  const visualArtifacts: VisualArtifact[] = [];
  const startAll = Date.now();
  const now = new Date().toISOString();
  const emit = options?.onProgress;

  // Stage: DNS & SSRF validation
  emit?.('dns_ssrf', 'running', `Validating ${rawTargetUrl}`);
  let currentValidation = await validateOutboundUrl(rawTargetUrl);
  const dnsInfo = await resolveDnsInfo(currentValidation.url.hostname);
  emit?.('dns_ssrf', 'completed', `Resolved ${dnsInfo.host} (${dnsInfo.ipv4.length} IPv4, ${dnsInfo.ipv6.length} IPv6) in ${dnsInfo.durationMs}ms`);

  let currentUrl = currentValidation.url.toString();
  let finalResponse: PinnedResponse | null = null;
  let firstHopTimings: PinnedResponse['timings'] | null = null;

  emit?.('http_tls', 'running', 'Fetching target with pinned DNS and capturing timings');
  for (let hop = 0; hop <= APP_CONFIG.liveMaxRedirects; hop += 1) {
    if (options?.signal?.aborted) {
      errors.push('Assessment cancelled by user.');
      break;
    }
    currentValidation = await validateOutboundUrl(currentUrl);

    try {
      const resp = await pinnedHttpRequest(currentValidation, {
        method: 'GET',
        timeoutMs: APP_CONFIG.liveFetchTimeoutMs,
        maxBytes: APP_CONFIG.liveMaxResponseBytes,
        accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
        signal: options?.signal,
      });
      if (hop === 0) firstHopTimings = resp.timings;

      const location = getHeaderString(resp.headers, 'location');
      if (resp.status >= 300 && resp.status < 400 && location) {
        const nextUrl = new URL(location, currentUrl).toString();
        redirectChain.push({ url: currentUrl, status: resp.status, location: nextUrl, latencyMs: resp.timings.totalMs });
        currentUrl = nextUrl;
        continue;
      }

      finalResponse = resp;
      break;
    } catch (err) {
      errors.push(err instanceof Error ? err.message : 'Request failed');
      break;
    }
  }

  const redirectLimitExceeded = !finalResponse && errors.length === 0 && redirectChain.length > 0;
  if (redirectLimitExceeded) {
    errors.push(`Exceeded maximum redirect limit (${APP_CONFIG.liveMaxRedirects}).`);
  }

  const finalParsed = currentValidation.url;
  const totalLatencyMs = Date.now() - startAll;

  let bodyText = '';
  let contentType: string | null = null;
  let pageTitle: string | null = null;
  let tlsInfo: TlsInfo | null = null;
  const securityHeaders: HeaderCheck[] = [];
  let cookies: CookieSecurityCheck[] = [];
  let corsCheck: LiveCheckSummary['corsCheck'] = {
    allowOrigin: null,
    allowCredentials: null,
    insecureCombination: false,
  };

  if (finalResponse && finalParsed.protocol === 'https:') {
    const port = finalParsed.port ? Number(finalParsed.port) : 443;
    tlsInfo = await inspectTlsCertificate(currentValidation, port);
  }

  if (finalResponse) {
    contentType = getHeaderString(finalResponse.headers, 'content-type');
    for (const policy of SECURITY_HEADER_POLICIES) {
      const val = getHeaderString(finalResponse.headers, policy.name);
      securityHeaders.push({
        name: policy.name,
        present: Boolean(val),
        value: val,
        recommendation: policy.recommendation,
        severityIfMissing: policy.severityIfMissing,
      });
    }

    cookies = auditSetCookieHeaders(finalResponse.headers['set-cookie'], finalParsed.protocol === 'https:');
    const allowOrigin = getHeaderString(finalResponse.headers, 'access-control-allow-origin');
    const allowCredentials = getHeaderString(finalResponse.headers, 'access-control-allow-credentials');
    corsCheck = {
      allowOrigin,
      allowCredentials,
      insecureCombination:
        allowOrigin === '*' && (allowCredentials || '').toLowerCase() === 'true',
    };

    if (contentType && /text\/html/i.test(contentType)) {
      bodyText = finalResponse.bodyText;
      const titleMatch = bodyText.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
      if (titleMatch) {
        pageTitle = titleMatch[1].replace(/\s+/g, ' ').trim().slice(0, 140);
      }
    } else {
      bodyText = finalResponse.bodyText.slice(0, 64 * 1024);
    }
  }

  const timings: RequestTimingBreakdown = {
    dnsMs: dnsInfo.error ? null : dnsInfo.durationMs,
    tcpMs: finalResponse?.timings.tcpMs ?? firstHopTimings?.tcpMs ?? null,
    tlsMs: finalResponse?.timings.tlsMs ?? firstHopTimings?.tlsMs ?? null,
    ttfbMs: finalResponse?.timings.ttfbMs ?? firstHopTimings?.ttfbMs ?? null,
    transferMs: finalResponse?.timings.transferMs ?? firstHopTimings?.transferMs ?? null,
    totalMs: totalLatencyMs,
  };
  emit?.('http_tls', finalResponse ? 'completed' : 'failed', `HTTP ${finalResponse?.status ?? 'error'} · ${totalLatencyMs}ms`);

  // Safe read-only checks on standard public/sensitive paths
  emit?.('endpoints_seo', 'running', 'Checking robots.txt, sitemap.xml, security.txt, and sensitive paths');
  const endpointPaths = ['/robots.txt', '/sitemap.xml', '/.well-known/security.txt', '/.env', '/.git/config'];
  const publicEndpointChecks: EndpointCheck[] = [];
  const origin = finalParsed.origin;
  let hasRobotsTxt = false;
  let hasSitemapXml = false;
  let sitemapUrlCount: number | null = null;

  for (const ep of endpointPaths) {
    if (options?.signal?.aborted) break;
    const probeUrl = `${origin}${ep}`;
    const probeStart = Date.now();
    try {
      const probeValidation = await validateOutboundUrl(probeUrl);
      const isSensitive = ep === '/.env' || ep === '/.git/config';
      const isSitemap = ep === '/sitemap.xml';
      const resp = await pinnedHttpRequest(probeValidation, {
        method: 'GET',
        timeoutMs: 4000,
        maxBytes: isSensitive ? 512 : isSitemap ? 64 * 1024 : 0,
        signal: options?.signal,
      });
      const probeType = getHeaderString(resp.headers, 'content-type');
      const snippet = isSensitive ? resp.bodyText : '';
      const isSensitiveMatch =
        (ep === '/.env' && resp.status === 200 && /^[A-Z0-9_]+\s*=/m.test(snippet)) ||
        (ep === '/.git/config' && resp.status === 200 && /\[core\]/i.test(snippet));

      if (ep === '/robots.txt' && resp.status >= 200 && resp.status < 300) hasRobotsTxt = true;
      if (isSitemap && resp.status >= 200 && resp.status < 300) {
        hasSitemapXml = true;
        sitemapUrlCount = (resp.bodyText.match(/<loc\b/gi) || []).length;
      }

      publicEndpointChecks.push({
        path: ep,
        status: resp.status,
        accessible: resp.status >= 200 && resp.status < 300,
        contentType: probeType,
        latencyMs: Date.now() - probeStart,
        note: isSensitiveMatch
          ? 'Sensitive configuration content appears publicly exposed.'
          : resp.status === 200
            ? 'Publicly reachable (200 OK).'
            : `Returned HTTP ${resp.status}.`,
      });
    } catch (err) {
      publicEndpointChecks.push({
        path: ep,
        status: null,
        accessible: false,
        contentType: null,
        latencyMs: Date.now() - probeStart,
        note: err instanceof Error ? err.message : 'Check failed',
      });
    }
  }

  const isHtml = Boolean(bodyText && /text\/html/i.test(contentType || ''));
  const seo = isHtml
    ? extractSeoMetadata(bodyText, pageTitle, hasRobotsTxt, hasSitemapXml, sitemapUrlCount)
    : null;
  const accessibility = isHtml ? analyzeHtmlAccessibility(bodyText) : null;
  emit?.('endpoints_seo', 'completed', `Probed ${publicEndpointChecks.length} paths · SEO & accessibility ${isHtml ? 'extracted' : 'skipped (non-HTML)'}`);

  // Broken link checks (same-origin + optional external) & resource sampling
  emit?.('links_resources', 'running', 'Sampling HTML resources and checking links');
  const brokenLinkChecks: BrokenLinkCheck[] = [];
  const externalLinkChecks: BrokenLinkCheck[] = [];
  let resources: ResourceBreakdown | null = null;

  if (isHtml) {
    const internalHrefs = new Set<string>();
    const externalHrefs = new Set<string>();
    const hrefRegex = /<a\b[^>]*href=["']([^"'#]+)["']/gi;
    let m: RegExpExecArray | null;
    while ((m = hrefRegex.exec(bodyText)) !== null) {
      try {
        const candidate = new URL(m[1], currentUrl);
        if (candidate.protocol !== 'http:' && candidate.protocol !== 'https:') continue;
        if (candidate.origin === origin) {
          if (internalHrefs.size < APP_CONFIG.liveMaxBrokenLinksChecked) internalHrefs.add(candidate.toString());
        } else if (options?.checkExternalLinks && externalHrefs.size < 8) {
          externalHrefs.add(candidate.toString());
        }
      } catch {
        // skip invalid href
      }
    }

    for (const linkUrl of internalHrefs) {
      if (options?.signal?.aborted) break;
      try {
        const linkValidation = await validateOutboundUrl(linkUrl);
        const resp = await pinnedHttpRequest(linkValidation, {
          method: 'HEAD',
          timeoutMs: 4000,
          maxBytes: 0,
          signal: options?.signal,
        });
        const ok = resp.status >= 200 && resp.status < 400;
        brokenLinkChecks.push({ url: linkUrl, status: resp.status, ok, note: ok ? 'Reachable' : `HTTP ${resp.status}` });
      } catch (err) {
        brokenLinkChecks.push({ url: linkUrl, status: null, ok: false, note: err instanceof Error ? err.message : 'Request failed' });
      }
    }

    for (const extUrl of externalHrefs) {
      if (options?.signal?.aborted) break;
      try {
        const linkValidation = await validateOutboundUrl(extUrl);
        const resp = await pinnedHttpRequest(linkValidation, {
          method: 'HEAD',
          timeoutMs: 4000,
          maxBytes: 0,
          signal: options?.signal,
        });
        const ok = resp.status >= 200 && resp.status < 400;
        externalLinkChecks.push({ url: extUrl, status: resp.status, ok, note: ok ? 'Reachable' : `HTTP ${resp.status}` });
      } catch (err) {
        externalLinkChecks.push({ url: extUrl, status: null, ok: false, note: err instanceof Error ? err.message : 'Blocked or unreachable' });
      }
    }

    const extracted = extractResourcesFromHtml(bodyText, currentUrl);
    const sampledExternal: SampledResource[] = [];
    let totalSampledBytes = 0;
    for (const cand of extracted.candidates.slice(0, 8)) {
      if (options?.signal?.aborted) break;
      const t0 = Date.now();
      try {
        const rv = await validateOutboundUrl(cand.url);
        const resp = await pinnedHttpRequest(rv, {
          method: 'HEAD',
          timeoutMs: 3500,
          maxBytes: 0,
          signal: options?.signal,
        });
        const lenHeader = getHeaderString(resp.headers, 'content-length');
        const bytes = lenHeader && /^\d+$/.test(lenHeader) ? Number(lenHeader) : null;
        if (bytes) totalSampledBytes += bytes;
        sampledExternal.push({
          url: cand.url,
          kind: cand.kind,
          status: resp.status,
          bytes,
          contentType: getHeaderString(resp.headers, 'content-type'),
          durationMs: Date.now() - t0,
        });
      } catch {
        sampledExternal.push({
          url: cand.url,
          kind: cand.kind,
          status: null,
          bytes: null,
          contentType: null,
          durationMs: Date.now() - t0,
        });
      }
    }

    resources = {
      scripts: extracted.scripts,
      stylesheets: extracted.stylesheets,
      images: extracted.images,
      fonts: extracted.fonts,
      totalInlineBytes: extracted.totalInlineBytes,
      sampledExternal,
      totalSampledBytes,
    };
  }
  emit?.('links_resources', 'completed', `${brokenLinkChecks.length} internal, ${externalLinkChecks.length} external links checked`);

  // Optional real headless browser inspection (never fakes screenshots if Chromium missing)
  let browserInspection: LiveCheckSummary['browserInspection'] = null;
  if (options?.runBrowserInspection !== false && finalResponse && !options?.signal?.aborted) {
    emit?.('browser_inspection', 'running', 'Checking headless Chromium availability');
    const browserOut = await runBrowserInspection({
      workspaceId,
      projectId,
      assessmentId,
      url: currentUrl,
      signal: options?.signal,
    });
    browserInspection = browserOut.result;
    visualArtifacts.push(...browserOut.artifacts);
    emit?.(
      'browser_inspection',
      browserOut.result.available ? 'completed' : 'skipped',
      browserOut.result.available
        ? `Captured ${browserOut.result.capturedViewports.length} viewport(s)`
        : browserOut.result.reason || 'Browser unavailable',
    );
  } else {
    emit?.('browser_inspection', 'skipped', 'Skipped or unavailable');
  }

  // Emit real timing waterfall VisualArtifact
  if (finalResponse) {
    visualArtifacts.push({
      id: generateId('art'),
      workspaceId,
      projectId,
      assessmentId,
      kind: 'timing_waterfall',
      title: `Request Timing Waterfall (${timings.totalMs} ms)`,
      mimeType: 'application/json',
      width: null,
      height: null,
      viewport: null,
      dataBase64: null,
      dataJson: {
        targetUrl: currentUrl,
        statusCode: finalResponse.status,
        timings,
        redirectChain,
      },
      caption: 'Observed DNS, TCP, TLS, TTFB, and transfer phase timings captured via pinned HTTP/HTTPS socket instrumentation.',
      sourceEngine: 'live-url-assessor/2.0',
      evidenceBasis: 'observed',
      createdAt: new Date().toISOString(),
    });
  }

  if (resources) {
    visualArtifacts.push({
      id: generateId('art'),
      workspaceId,
      projectId,
      assessmentId,
      kind: 'resource_breakdown',
      title: `Resource Breakdown (${resources.scripts} JS, ${resources.stylesheets} CSS, ${resources.images} IMG)`,
      mimeType: 'application/json',
      width: null,
      height: null,
      viewport: null,
      dataBase64: null,
      dataJson: resources as unknown as Record<string, unknown>,
      caption: 'Observed HTML asset references, inline bytes, and HEAD-sampled external asset sizes.',
      sourceEngine: 'live-url-assessor/2.0',
      evidenceBasis: 'observed',
      createdAt: new Date().toISOString(),
    });
  }

  const summary: LiveCheckSummary = {
    checkedAt: now,
    targetUrl: rawTargetUrl,
    finalUrl: currentUrl,
    reachable: Boolean(finalResponse && finalResponse.status < 500),
    statusCode: finalResponse?.status ?? null,
    statusText: finalResponse?.statusText ?? null,
    totalLatencyMs,
    ttfbMs: timings.ttfbMs,
    contentType,
    contentLengthBytes: Buffer.byteLength(bodyText, 'utf8'),
    pageTitle,
    redirectChain,
    tls: tlsInfo,
    securityHeaders,
    publicEndpointChecks,
    brokenLinkChecks,
    externalLinkChecks,
    dns: dnsInfo,
    timings,
    cookies,
    corsCheck,
    seo,
    accessibility,
    resources,
    browserInspection,
    errors,
  };

  // Generate honest evidence-based findings with CWE/OWASP metadata
  const findings: Finding[] = [];
  let idx = 1;
  const add = (
    item: Omit<Finding, 'id' | 'code' | 'workspaceId' | 'projectId' | 'assessmentId' | 'createdAt' | 'updatedAt'>,
  ) => {
    findings.push({
      id: generateId('fnd'),
      code: `LIVE-${String(idx++).padStart(3, '0')}`,
      workspaceId,
      projectId,
      assessmentId,
      createdAt: now,
      updatedAt: now,
      evidenceBasis: 'observed',
      ...item,
    });
  };

  if (finalParsed.protocol === 'http:') {
    add({
      title: 'Live endpoint served over unencrypted HTTP',
      description: `The final response URL "${currentUrl}" does not use HTTPS.`,
      severity: 'high',
      category: 'live_web',
      file: currentUrl,
      line: null,
      evidence: `Final URL scheme: ${finalParsed.protocol}`,
      rootCause: 'Plain HTTP traffic can be intercepted or tampered with in transit.',
      remediation: 'Provision a TLS certificate and enforce permanent 301/308 redirects to HTTPS.',
      confidence: 'high',
      verificationStatus: 'verified',
      engine: 'live-url-assessor',
      estimatedEffort: 'small',
      cwe: 'CWE-319',
      owasp: 'A02:2021 Cryptographic Failures',
      howDetected: 'Followed redirect chain and inspected final response URL protocol scheme.',
      whyItMatters: 'Unencrypted HTTP allows eavesdropping, session hijacking, and content injection.',
      reproductionSteps: `curl -sIL ${rawTargetUrl}`,
      verifySteps: 'Confirm HTTP redirects to HTTPS with 301/308 and Strict-Transport-Security is returned.',
    });
  }

  if (tlsInfo) {
    if (!tlsInfo.authorized) {
      add({
        title: 'TLS certificate validation failed',
        description: `Certificate verification reported: ${tlsInfo.authorizationError || 'untrusted certificate'}.`,
        severity: 'critical',
        category: 'live_web',
        file: currentUrl,
        line: null,
        evidence: `Issuer: ${tlsInfo.issuer || 'unknown'} | Valid to: ${tlsInfo.validTo || 'unknown'}`,
        rootCause: 'Expired, self-signed, or hostname-mismatched TLS certificates break browser trust and transport security.',
        remediation: 'Install a valid CA-issued certificate covering the target domain and automate renewal.',
        confidence: 'high',
        verificationStatus: 'verified',
        engine: 'live-tls-assessor',
        estimatedEffort: 'small',
        cwe: 'CWE-295',
        owasp: 'A02:2021 Cryptographic Failures',
        howDetected: 'TLS handshake verified leaf certificate chain against system trust store.',
        whyItMatters: 'Browsers display security warnings or block requests, and MITM attacks become possible.',
        reproductionSteps: `openssl s_client -connect ${finalParsed.hostname}:${finalParsed.port || 443} -servername ${finalParsed.hostname}`,
        verifySteps: 'Re-run live scan and confirm tls.authorized === true.',
      });
    } else if (tlsInfo.daysRemaining !== null && tlsInfo.daysRemaining < 21) {
      add({
        title: `TLS certificate expires in ${tlsInfo.daysRemaining} day(s)`,
        description: `Certificate for ${finalParsed.hostname} expires on ${tlsInfo.validTo}.`,
        severity: tlsInfo.daysRemaining < 7 ? 'high' : 'medium',
        category: 'reliability',
        file: currentUrl,
        line: null,
        evidence: `validTo=${tlsInfo.validTo} (${tlsInfo.daysRemaining} days remaining)`,
        rootCause: 'An expiring certificate will cause outages if renewal automation fails.',
        remediation: 'Renew the certificate and verify automated renewal jobs.',
        confidence: 'high',
        verificationStatus: 'verified',
        engine: 'live-tls-assessor',
        estimatedEffort: 'small',
        cwe: 'CWE-298',
        owasp: 'A02:2021 Cryptographic Failures',
        howDetected: 'Inspected certificate valid_to timestamp during TLS handshake.',
        whyItMatters: 'Expired TLS certificates cause immediate outage across modern browsers and API clients.',
        verifySteps: 'Re-run scan after renewal and confirm daysRemaining > 30.',
      });
    }
  }

  for (const policy of SECURITY_HEADER_POLICIES) {
    const hc = securityHeaders.find((h) => h.name === policy.name);
    if (hc && !hc.present && finalResponse) {
      add({
        title: `Missing HTTP security header: ${hc.name}`,
        description: `The response from "${currentUrl}" did not include the ${hc.name} header.`,
        severity: hc.severityIfMissing,
        category: 'live_web',
        file: currentUrl,
        line: null,
        evidence: `HTTP ${finalResponse.status} response lacked header "${hc.name}".`,
        rootCause: 'Defense-in-depth browser security headers are not configured on the edge proxy or application server.',
        remediation: hc.recommendation,
        confidence: 'high',
        verificationStatus: 'verified',
        engine: 'live-header-assessor',
        estimatedEffort: 'small',
        cwe: policy.cwe,
        owasp: policy.owasp,
        howDetected: 'Inspected HTTP response headers from GET request.',
        whyItMatters: `Missing ${hc.name} reduces browser defense-in-depth protections.`,
        reproductionSteps: `curl -sI ${currentUrl} | grep -i ${hc.name}`,
        verifySteps: `Confirm response includes ${hc.name} with a hardened directive.`,
      });
    }
  }

  if (corsCheck.insecureCombination) {
    add({
      title: 'Insecure CORS configuration: wildcard origin with credentials',
      description: 'Response returned Access-Control-Allow-Origin: * alongside Access-Control-Allow-Credentials: true.',
      severity: 'high',
      category: 'security',
      file: currentUrl,
      line: null,
      evidence: `ACAO=${corsCheck.allowOrigin}; ACAC=${corsCheck.allowCredentials}`,
      rootCause: 'Misconfigured CORS middleware reflects or combines wildcard origin with credential allowance.',
      remediation: 'Use an explicit allowlist of trusted origins when Access-Control-Allow-Credentials is true.',
      confidence: 'high',
      verificationStatus: 'verified',
      engine: 'live-cors-assessor',
      estimatedEffort: 'small',
      cwe: 'CWE-942',
      owasp: 'A05:2021 Security Misconfiguration',
    });
  }

  for (const ck of cookies) {
    if (ck.issues.length > 0) {
      add({
        title: `Cookie "${ck.name}" missing hardening attributes`,
        description: ck.issues.join('; '),
        severity: ck.issues.some((i) => i.includes('HttpOnly') || i.includes('Secure')) ? 'medium' : 'low',
        category: 'security',
        file: currentUrl,
        line: null,
        evidence: `Set-Cookie: ${ck.name} (secure=${ck.secure}, httpOnly=${ck.httpOnly}, sameSite=${ck.sameSite ?? 'none'})`,
        rootCause: 'Session or application cookies were issued without explicit browser protection flags.',
        remediation: 'Set Secure, HttpOnly, and SameSite=Lax/Strict on session cookies.',
        confidence: 'high',
        verificationStatus: 'verified',
        engine: 'live-cookie-assessor',
        estimatedEffort: 'small',
        cwe: 'CWE-614',
        owasp: 'A05:2021 Security Misconfiguration',
      });
    }
  }

  for (const ep of publicEndpointChecks) {
    if (ep.note.includes('Sensitive configuration content')) {
      add({
        title: `Sensitive file publicly accessible: ${ep.path}`,
        description: `A read-only probe to ${origin}${ep.path} returned HTTP 200 with recognizable configuration markers.`,
        severity: 'critical',
        category: 'security',
        file: `${origin}${ep.path}`,
        line: null,
        evidence: `GET ${ep.path} returned HTTP ${ep.status} (${ep.contentType || 'unknown type'}).`,
        rootCause: 'Web server static file root or reverse proxy exposes hidden dotfiles.',
        remediation: 'Block access to dotfiles (/.env, /.git) at the web server/CDN immediately and rotate any exposed secrets.',
        confidence: 'high',
        verificationStatus: 'verified',
        engine: 'live-endpoint-assessor',
        estimatedEffort: 'small',
        cwe: 'CWE-538',
        owasp: 'A05:2021 Security Misconfiguration',
      });
    }
  }

  if (accessibility) {
    if (!accessibility.htmlLang) {
      add({
        title: 'HTML document missing lang attribute',
        description: 'The root <html> tag does not specify a language attribute (e.g., lang="en").',
        severity: 'medium',
        category: 'accessibility',
        file: currentUrl,
        line: null,
        evidence: '<html> tag lacked lang="..." attribute.',
        rootCause: 'Screen readers rely on the lang attribute to pick accurate pronunciation rules.',
        remediation: 'Add an explicit BCP-47 lang attribute to the <html> element.',
        confidence: 'high',
        verificationStatus: 'verified',
        engine: 'live-accessibility-assessor',
        estimatedEffort: 'small',
        cwe: 'CWE-1127',
      });
    }
    if (!accessibility.hasViewportMeta) {
      add({
        title: 'Missing responsive viewport meta tag',
        description: 'The HTML head lacks <meta name="viewport" content="width=device-width, initial-scale=1">.',
        severity: 'low',
        category: 'accessibility',
        file: currentUrl,
        line: null,
        evidence: 'No viewport meta tag matched in rendered HTML.',
        rootCause: 'Mobile browsers zoom pages out without a viewport meta directive.',
        remediation: 'Include <meta name="viewport" content="width=device-width, initial-scale=1"> inside <head>.',
        confidence: 'high',
        verificationStatus: 'verified',
        engine: 'live-accessibility-assessor',
        estimatedEffort: 'small',
      });
    }
    if (accessibility.imagesMissingAlt > 0) {
      add({
        title: `${accessibility.imagesMissingAlt} image(s) missing alt text`,
        description: `${accessibility.imagesMissingAlt} of ${accessibility.imagesTotal} <img> elements lacked alt text or decorative markers.`,
        severity: 'medium',
        category: 'accessibility',
        file: currentUrl,
        line: null,
        evidence: `imagesTotal=${accessibility.imagesTotal}, imagesMissingAlt=${accessibility.imagesMissingAlt}`,
        rootCause: 'Images were rendered without descriptive alt text or role="presentation" / aria-hidden="true".',
        remediation: 'Add concise alt text for meaningful images or empty alt="" for purely decorative images.',
        confidence: 'high',
        verificationStatus: 'verified',
        engine: 'live-accessibility-assessor',
        estimatedEffort: 'small',
      });
    }
    if (accessibility.inputsMissingLabel > 0) {
      add({
        title: `${accessibility.inputsMissingLabel} form control(s) missing accessible label`,
        description: `${accessibility.inputsMissingLabel} of ${accessibility.inputsTotal} inputs lacked an associated <label>, aria-label, or title.`,
        severity: 'medium',
        category: 'accessibility',
        file: currentUrl,
        line: null,
        evidence: `inputsTotal=${accessibility.inputsTotal}, inputsMissingLabel=${accessibility.inputsMissingLabel}`,
        rootCause: 'Form fields rely solely on placeholders or unlabeled wrappers.',
        remediation: 'Associate every form input with a <label for="..."> or explicit aria-label.',
        confidence: 'high',
        verificationStatus: 'verified',
        engine: 'live-accessibility-assessor',
        estimatedEffort: 'small',
      });
    }
    if (accessibility.buttonsMissingText > 0 || accessibility.linksMissingText > 0) {
      add({
        title: 'Interactive buttons or links missing accessible names',
        description: `Detected ${accessibility.buttonsMissingText} empty button(s) and ${accessibility.linksMissingText} empty link(s).`,
        severity: 'low',
        category: 'accessibility',
        file: currentUrl,
        line: null,
        evidence: `buttonsMissingText=${accessibility.buttonsMissingText}, linksMissingText=${accessibility.linksMissingText}`,
        rootCause: 'Icon-only controls lack aria-label or screen-reader-only text.',
        remediation: 'Provide visible text or descriptive aria-label attributes on all buttons and anchors.',
        confidence: 'medium',
        verificationStatus: 'verified',
        engine: 'live-accessibility-assessor',
        estimatedEffort: 'small',
      });
    }
  }

  if (seo && !seo.metaDescription) {
    add({
      title: 'Missing HTML meta description',
      description: `The page "${currentUrl}" does not define <meta name="description">.`,
      severity: 'info',
      category: 'maintainability',
      file: currentUrl,
      line: null,
      evidence: 'No <meta name="description"> tag found in HTML.',
      rootCause: 'Search engines and link previews fall back to arbitrary page snippets without a meta description.',
      remediation: 'Add a concise 120–160 character meta description matching page intent.',
      confidence: 'high',
      verificationStatus: 'verified',
      engine: 'live-seo-assessor',
      estimatedEffort: 'small',
    });
  }

  const brokenLinks = brokenLinkChecks.filter((l) => !l.ok && (l.status === 404 || l.status === 500 || l.status === null));
  if (brokenLinks.length > 0) {
    add({
      title: `${brokenLinks.length} broken or unreachable same-origin link(s) detected`,
      description: 'Read-only HEAD checks on sampled anchor links returned error statuses.',
      severity: 'low',
      category: 'reliability',
      file: currentUrl,
      line: null,
      evidence: brokenLinks.map((b) => `${b.url} (${b.note})`).join('; '),
      rootCause: 'Removed routes, typos, or unstable endpoints remain linked from the rendered HTML.',
      remediation: 'Update or remove broken links and add automated link verification to CI.',
      confidence: 'medium',
      verificationStatus: 'needs_review',
      engine: 'live-link-assessor',
      estimatedEffort: 'small',
    });
  }

  if (totalLatencyMs > 1500 && finalResponse) {
    add({
      title: `Slow initial HTTP response (${totalLatencyMs} ms)`,
      description: `Fetching "${currentUrl}" took ${totalLatencyMs} ms end-to-end.`,
      severity: 'medium',
      category: 'performance',
      file: currentUrl,
      line: null,
      evidence: `totalLatencyMs=${totalLatencyMs}, dnsMs=${timings.dnsMs ?? 'n/a'}, tcpMs=${timings.tcpMs ?? 'n/a'}, tlsMs=${timings.tlsMs ?? 'n/a'}, ttfbMs=${timings.ttfbMs ?? 'n/a'}`,
      rootCause: 'Cold starts, unoptimized server handlers, database latency, or missing caching can elevate TTFB.',
      remediation: 'Profile server request handlers, enable HTTP caching/compression, and verify CDN routing.',
      confidence: 'medium',
      verificationStatus: 'verified',
      engine: 'live-latency-assessor',
      estimatedEffort: 'medium',
    });
  }

  if (browserInspection?.available && browserInspection.responsiveIssues.length > 0) {
    add({
      title: `Horizontal viewport overflow detected on ${browserInspection.responsiveIssues.length} viewport(s)`,
      description: browserInspection.responsiveIssues
        .map((r) => `${r.viewport}: +${r.overflowPx}px overflow`)
        .join('; '),
      severity: 'medium',
      category: 'accessibility',
      file: currentUrl,
      line: null,
      evidence: JSON.stringify(browserInspection.responsiveIssues),
      rootCause: 'Fixed-width containers or unconstrained media exceed viewport width.',
      remediation: 'Replace rigid widths with fluid CSS rules (max-w-full, overflow-x-auto on data tables).',
      confidence: 'high',
      verificationStatus: 'verified',
      engine: 'playwright-chromium',
      estimatedEffort: 'small',
    });
  }

  if (browserInspection?.available && browserInspection.axeViolations && browserInspection.axeViolations.length > 0) {
    for (const v of browserInspection.axeViolations.slice(0, 15)) {
      const severity: FindingSeverity =
        v.impact === 'critical'
          ? 'high'
          : v.impact === 'serious'
            ? 'medium'
            : v.impact === 'moderate'
              ? 'low'
              : 'info';
      const nodeSamples = v.nodes
        .slice(0, 3)
        .map((n) => `${n.target.join(' ')} :: ${n.html}`)
        .join('\n');
      add({
        title: `Accessibility (axe-core): ${v.help}`,
        description: `${v.description} (${v.nodes.length} affected element sample(s)).`,
        severity,
        category: 'accessibility',
        file: currentUrl,
        line: null,
        evidence: nodeSamples || v.id,
        rootCause: `axe-core rule "${v.id}" flagged WCAG compliance issue (impact: ${v.impact || 'minor'}).`,
        remediation: `Review rule guidance at ${v.helpUrl} and update the affected DOM elements.`,
        confidence: 'high',
        verificationStatus: 'verified',
        engine: 'axe-core',
        estimatedEffort: 'small',
        howDetected: `Executed axe-core inside headless Chromium against rendered DOM of ${currentUrl}.`,
        whyItMatters: 'Accessibility violations impair screen reader, keyboard, and low-vision users.',
        verifySteps: 'Re-run live assessment and verify the axe-core rule passes.',
      });
    }
  }

  if (browserInspection?.available && browserInspection.consoleErrors.filter((e) => e.level === 'error' || e.level === 'pageerror').length > 0) {
    const errs = browserInspection.consoleErrors.filter((e) => e.level === 'error' || e.level === 'pageerror');
    add({
      title: `${errs.length} browser runtime/console error(s) observed`,
      description: 'Headless Chromium recorded JavaScript or console errors during page load.',
      severity: errs.some((e) => e.level === 'pageerror') ? 'medium' : 'low',
      category: 'reliability',
      file: currentUrl,
      line: null,
      evidence: errs.slice(0, 5).map((e) => `[${e.level}] ${e.message}`).join('\n'),
      rootCause: 'Uncaught exceptions, failed resources, or CSP blocks emitted errors during rendering.',
      remediation: 'Inspect console error stack traces and fix failing scripts or missing assets.',
      confidence: 'high',
      verificationStatus: 'verified',
      engine: 'playwright-chromium',
      estimatedEffort: 'small',
    });
  }

  if (browserInspection?.available && browserInspection.failedRequests.length > 0) {
    add({
      title: `${browserInspection.failedRequests.length} failed sub-resource network request(s)`,
      description: 'Browser network instrumentation captured aborted or 4xx/5xx asset requests.',
      severity: 'low',
      category: 'reliability',
      file: currentUrl,
      line: null,
      evidence: browserInspection.failedRequests
        .slice(0, 6)
        .map((r) => `${r.status ?? 'ERR'} ${r.url} (${r.error})`)
        .join('\n'),
      rootCause: 'Broken asset URLs, blocked third-party origins, or server errors prevented full loading.',
      remediation: 'Fix or remove broken sub-resource references and ensure all required assets return HTTP 2xx.',
      confidence: 'high',
      verificationStatus: 'verified',
      engine: 'playwright-chromium',
      estimatedEffort: 'small',
    });
  }

  return { summary, findings, visualArtifacts };
}
