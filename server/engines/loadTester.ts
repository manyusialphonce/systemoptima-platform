import http from 'http';
import https from 'https';
import type { LoadTestResult, VisualArtifact } from '../../src/shared/types.js';
import { generateId } from '../security/crypto.js';
import { validateOutboundUrl } from '../security/ssrf.js';

function percentile(sorted: number[], pct: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((pct / 100) * sorted.length) - 1));
  return Math.round(sorted[idx]);
}

function buildHistogram(latencies: number[]): { label: string; count: number }[] {
  const buckets = [
    { label: '0–50ms', max: 50, count: 0 },
    { label: '50–150ms', max: 150, count: 0 },
    { label: '150–300ms', max: 300, count: 0 },
    { label: '300–750ms', max: 750, count: 0 },
    { label: '750–1500ms', max: 1500, count: 0 },
    { label: '1500ms+', max: Number.POSITIVE_INFINITY, count: 0 },
  ];
  for (const ms of latencies) {
    const bucket = buckets.find((b) => ms <= b.max) || buckets[buckets.length - 1];
    bucket.count += 1;
  }
  return buckets.map(({ label, count }) => ({ label, count }));
}

export async function runControlledLoadTest(params: {
  workspaceId: string;
  projectId: string;
  assessmentId: string;
  targetUrl: string;
  method: 'GET' | 'HEAD';
  concurrency: number;
  maxRequests: number;
  durationLimitMs: number;
  rpsLimit: number;
  signal?: AbortSignal;
}): Promise<{ result: LoadTestResult; artifact: VisualArtifact }> {
  // Hard server-side safety ceilings regardless of caller input
  const concurrency = Math.max(1, Math.min(10, params.concurrency));
  const maxRequests = Math.max(5, Math.min(200, params.maxRequests));
  const durationLimitMs = Math.max(1000, Math.min(15_000, params.durationLimitMs));
  const rpsLimit = Math.max(1, Math.min(25, params.rpsLimit));

  const validation = await validateOutboundUrl(params.targetUrl);
  const { url, resolvedAddress, resolvedFamily } = validation;
  const isHttps = url.protocol === 'https:';
  const transport = isHttps ? https : http;
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  const port = url.port ? Number(url.port) : isHttps ? 443 : 80;
  const minIntervalMs = Math.ceil(1000 / rpsLimit);

  const startedAt = new Date().toISOString();
  const startWall = Date.now();
  const deadline = startWall + durationLimitMs;

  let dispatched = 0;
  let succeeded = 0;
  let failed = 0;
  let bytesTransferred = 0;
  let nextSlotAt = Date.now();
  const statusDistribution: Record<string, number> = {};
  const latencies: number[] = [];
  const errors = new Set<string>();
  let aborted = false;

  const singleRequest = (): Promise<void> =>
    new Promise((resolve) => {
      const reqStart = Date.now();
      const req = transport.request(
        {
          hostname,
          port,
          path: `${url.pathname || '/'}${url.search || ''}`,
          method: params.method,
          servername: isHttps ? hostname : undefined,
          headers: {
            Host: url.host,
            'User-Agent': 'SYSTEMOPTIMA-AuthorizedLoadTest/1.0',
            Connection: 'close',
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
          const codeKey = String(res.statusCode ?? 0);
          statusDistribution[codeKey] = (statusDistribution[codeKey] || 0) + 1;
          let size = 0;
          res.on('data', (chunk: Buffer) => {
            size += chunk.length;
            if (size > 256 * 1024) {
              res.destroy();
            }
          });
          res.on('end', () => {
            bytesTransferred += size;
            latencies.push(Date.now() - reqStart);
            if ((res.statusCode ?? 500) < 400) succeeded += 1;
            else failed += 1;
            resolve();
          });
          res.on('close', () => {
            if (!res.complete && size > 256 * 1024) {
              bytesTransferred += size;
              latencies.push(Date.now() - reqStart);
              if ((res.statusCode ?? 500) < 400) succeeded += 1;
              else failed += 1;
              resolve();
            }
          });
          res.on('error', (err) => {
            failed += 1;
            if (errors.size < 8) errors.add(err.message);
            resolve();
          });
        },
      );

      req.setTimeout(5000, () => {
        req.destroy(new Error('Request timeout (>5s)'));
      });
      req.on('error', (err) => {
        failed += 1;
        if (errors.size < 8) errors.add(err.message);
        resolve();
      });
      req.end();
    });

  const worker = async () => {
    while (true) {
      if (params.signal?.aborted) {
        aborted = true;
        return;
      }
      if (Date.now() >= deadline || dispatched >= maxRequests) {
        return;
      }
      dispatched += 1;

      const now = Date.now();
      const waitMs = Math.max(0, nextSlotAt - now);
      nextSlotAt = Math.max(now, nextSlotAt) + minIntervalMs;
      if (waitMs > 0) {
        await new Promise((r) => setTimeout(r, waitMs));
      }
      if (params.signal?.aborted) {
        aborted = true;
        return;
      }
      await singleRequest();
    }
  };

  await Promise.all(Array.from({ length: concurrency }, () => worker()));

  const completedAt = new Date().toISOString();
  const elapsedSec = Math.max(0.05, (Date.now() - startWall) / 1000);
  const sorted = [...latencies].sort((a, b) => a - b);
  const avg = sorted.length > 0 ? Math.round(sorted.reduce((s, n) => s + n, 0) / sorted.length) : 0;
  const totalRequests = succeeded + failed;

  const result: LoadTestResult = {
    startedAt,
    completedAt,
    targetUrl: params.targetUrl,
    method: params.method,
    concurrency,
    maxRequests,
    durationLimitMs,
    rpsLimit,
    totalRequests,
    succeeded,
    failed,
    aborted,
    statusDistribution,
    throughputRps: Math.round((totalRequests / elapsedSec) * 100) / 100,
    bytesTransferred,
    latencyMs: {
      min: sorted[0] ?? 0,
      avg,
      p50: percentile(sorted, 50),
      p95: percentile(sorted, 95),
      p99: percentile(sorted, 99),
      max: sorted[sorted.length - 1] ?? 0,
    },
    histogramBuckets: buildHistogram(sorted),
    errors: Array.from(errors),
  };

  const artifact: VisualArtifact = {
    id: generateId('art'),
    workspaceId: params.workspaceId,
    projectId: params.projectId,
    assessmentId: params.assessmentId,
    kind: 'load_test_histogram',
    title: `Load Test Latency Distribution (${totalRequests} reqs, ${result.throughputRps} rps)`,
    mimeType: 'application/json',
    width: null,
    height: null,
    viewport: null,
    dataBase64: null,
    dataJson: {
      buckets: result.histogramBuckets,
      latencyMs: result.latencyMs,
      throughputRps: result.throughputRps,
      statusDistribution: result.statusDistribution,
      concurrency,
      method: params.method,
      targetUrl: params.targetUrl,
    },
    caption: `Controlled authorized ${params.method} test (${concurrency} workers, cap ${maxRequests} reqs / ${rpsLimit} rps).`,
    sourceEngine: 'controlled-load-tester',
    evidenceBasis: 'observed',
    createdAt: completedAt,
  };

  return { result, artifact };
}
