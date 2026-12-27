import fs from 'fs';
import os from 'os';
import path from 'path';
import type {
  AxeViolationSummary,
  BrowserInspectionResult,
  BrowserNetworkResource,
  VisualArtifact,
} from '../../src/shared/types.js';
import { generateId } from '../security/crypto.js';
import { validateOutboundUrl } from '../security/ssrf.js';

const VIEWPORTS: {
  name: 'desktop' | 'tablet' | 'mobile';
  width: number;
  height: number;
  kind: VisualArtifact['kind'];
}[] = [
  { name: 'desktop', width: 1440, height: 900, kind: 'screenshot_desktop' },
  { name: 'tablet', width: 768, height: 1024, kind: 'screenshot_tablet' },
  { name: 'mobile', width: 390, height: 844, kind: 'screenshot_mobile' },
];

export interface BrowserInspectionOutput {
  result: BrowserInspectionResult;
  artifacts: VisualArtifact[];
}

function findPlaywrightCachedBinaries(): string[] {
  const roots = [
    process.env.PLAYWRIGHT_BROWSERS_PATH,
    path.join(os.homedir(), '.cache', 'ms-playwright'),
    '/ms-playwright',
  ].filter((p): p is string => Boolean(p));

  const found: string[] = [];
  for (const root of roots) {
    try {
      if (!fs.existsSync(root)) continue;
      const entries = fs.readdirSync(root);
      // Prefer full chromium, fall back to chromium_headless_shell
      entries.sort((a, b) => {
        if (a.startsWith('chromium-') && !b.startsWith('chromium-')) return -1;
        if (b.startsWith('chromium-') && !a.startsWith('chromium-')) return 1;
        return b.localeCompare(a);
      });
      for (const entry of entries) {
        if (!entry.startsWith('chromium')) continue;
        const candidates = [
          path.join(root, entry, 'chrome-linux', 'chrome'),
          path.join(root, entry, 'chrome-linux64', 'chrome'),
          path.join(root, entry, 'chrome-headless-shell-linux64', 'chrome-headless-shell'),
          path.join(root, entry, 'chrome-linux', 'headless_shell'),
        ];
        for (const c of candidates) {
          if (fs.existsSync(c)) found.push(c);
        }
      }
    } catch {
      // ignore unreadable dirs
    }
  }
  return found;
}

export function detectBrowserBinary(): { executablePath: string | null; attemptedPaths: string[] } {
  const systemPaths = [
    process.env.CHROMIUM_PATH,
    ...findPlaywrightCachedBinaries(),
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
  ].filter((p): p is string => Boolean(p));

  for (const candidate of systemPaths) {
    try {
      if (fs.existsSync(candidate)) {
        return { executablePath: candidate, attemptedPaths: systemPaths };
      }
    } catch {
      // continue checking
    }
  }
  return { executablePath: null, attemptedPaths: systemPaths };
}

function loadAxeCoreSource(): string | null {
  try {
    const candidates = [
      path.resolve(process.cwd(), 'node_modules/axe-core/axe.min.js'),
      path.resolve(process.cwd(), 'node_modules/axe-core/axe.js'),
    ];
    for (const c of candidates) {
      if (fs.existsSync(c)) return fs.readFileSync(c, 'utf8');
    }
    return null;
  } catch {
    return null;
  }
}

export interface BrowserInspectOptions {
  workspaceId: string;
  projectId: string;
  assessmentId: string;
  url: string;
  signal?: AbortSignal;
  /** Internal test hook ONLY — never exposed via HTTP APIs. */
  _testUrlValidator?: (url: string) => Promise<void>;
}

/**
 * Runs real headless Chromium inspection via playwright-core + axe-core.
 * Enforces strict SSRF route interception, isolated browser contexts, execution timeouts,
 * and never fabricates screenshots or metrics.
 */
export async function runBrowserInspection(
  params: BrowserInspectOptions,
): Promise<BrowserInspectionOutput> {
  const checkedAt = new Date().toISOString();
  const { executablePath, attemptedPaths } = detectBrowserBinary();

  const unavailable = (reason: string): BrowserInspectionOutput => ({
    result: {
      available: false,
      engine: null,
      reason,
      checkedAt,
      attemptedPaths,
      consoleErrors: [],
      failedRequests: [],
      webVitals: {
        lcpMs: null,
        cls: null,
        inpMs: null,
        domContentLoadedMs: null,
        loadEventMs: null,
      },
      responsiveIssues: [],
      capturedViewports: [],
      axeViolations: [],
      networkResources: [],
    },
    artifacts: [],
  });

  if (params.signal?.aborted) {
    return unavailable('Browser inspection skipped because the assessment was cancelled.');
  }

  const validateUrl = params._testUrlValidator
    ? params._testUrlValidator
    : async (u: string) => {
        await validateOutboundUrl(u);
      };

  // Strictly validate initial URL before launching Chromium
  await validateUrl(params.url);

  if (!executablePath) {
    return unavailable(
      'Headless Chromium is not installed in this container runtime. Run `playwright-core install chromium-headless-shell` or set CHROMIUM_PATH to enable real screenshots and axe-core checks.',
    );
  }

  let playwrightModule: typeof import('playwright-core') | null = null;
  try {
    playwrightModule = await import('playwright-core');
  } catch {
    return unavailable(
      `Chromium binary found at ${executablePath}, but "playwright-core" package is not installed.`,
    );
  }

  if (!playwrightModule?.chromium) {
    return unavailable('Loaded playwright-core module did not expose chromium launcher.');
  }

  let browser: Awaited<ReturnType<typeof playwrightModule.chromium.launch>> | null = null;
  const consoleErrors: BrowserInspectionResult['consoleErrors'] = [];
  const failedRequests: BrowserInspectionResult['failedRequests'] = [];
  const responsiveIssues: BrowserInspectionResult['responsiveIssues'] = [];
  const capturedViewports: string[] = [];
  const artifacts: VisualArtifact[] = [];
  const responseStatusMap = new Map<string, number>();

  let webVitals: BrowserInspectionResult['webVitals'] = {
    lcpMs: null,
    cls: null,
    inpMs: null,
    domContentLoadedMs: null,
    loadEventMs: null,
  };
  let axeViolations: AxeViolationSummary[] = [];
  let axePassesCount = 0;
  let axeIncompleteCount = 0;
  let networkResources: BrowserNetworkResource[] = [];
  let transferBytes: BrowserInspectionResult['transferBytes'] = {
    html: 0,
    script: 0,
    css: 0,
    image: 0,
    other: 0,
    total: 0,
  };

  try {
    browser = await playwrightModule.chromium.launch({
      executablePath,
      headless: true,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-gpu',
        '--disable-background-networking',
        '--disable-default-apps',
        '--disable-extensions',
        '--disable-sync',
        '--no-first-run',
      ],
    });

    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      ignoreHTTPSErrors: false,
      javaScriptEnabled: true,
      userAgent: 'SYSTEMOPTIMA-SafeBrowser/2.0 (+read-only)',
    });

    // Enforce SSRF validation on every navigation and sub-resource request inside Chromium
    await context.route('**/*', async (route) => {
      const reqUrl = route.request().url();
      if (reqUrl.startsWith('data:') || reqUrl.startsWith('about:') || reqUrl.startsWith('blob:')) {
        await route.continue();
        return;
      }
      try {
        await validateUrl(reqUrl);
        await route.continue();
      } catch {
        await route.abort('blockedbyclient');
      }
    });

    const page = await context.newPage();
    page.setDefaultTimeout(15_000);

    page.on('console', (msg) => {
      const level = msg.type();
      if (level === 'error' || level === 'warning') {
        if (consoleErrors.length < 40) {
          consoleErrors.push({
            level,
            message: String(msg.text() || '').slice(0, 400),
            source: msg.location()?.url || undefined,
          });
        }
      }
    });

    page.on('pageerror', (err) => {
      if (consoleErrors.length < 40) {
        consoleErrors.push({
          level: 'pageerror',
          message: String(err.message || err).slice(0, 400),
        });
      }
    });

    page.on('requestfailed', (req) => {
      if (failedRequests.length < 40) {
        failedRequests.push({
          url: req.url(),
          status: null,
          error: req.failure()?.errorText || 'Request failed',
        });
      }
    });

    page.on('response', (res) => {
      const status = res.status();
      responseStatusMap.set(res.url(), status);
      if (status >= 400 && failedRequests.length < 40) {
        failedRequests.push({
          url: res.url(),
          status,
          error: `HTTP ${status}`,
        });
      }
    });

    await page.goto(params.url, { waitUntil: 'networkidle', timeout: 22_000 }).catch(async () => {
      // Fallback to load event if target holds open long-polling/streaming connections
      await page.goto(params.url, { waitUntil: 'load', timeout: 18_000 });
    });

    // Collect real navigation timing, Web Vitals, and resource waterfall entries
    const perfData = await page.evaluate(() => {
      const navEntries = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
      const nav = navEntries[0];
      let lcpMs: number | null = null;
      let cls = 0;
      try {
        const lcpEntries = performance.getEntriesByType('largest-contentful-paint');
        if (lcpEntries.length > 0) {
          lcpMs = Math.round(lcpEntries[lcpEntries.length - 1].startTime);
        }
        const shiftEntries = performance.getEntriesByType('layout-shift') as (PerformanceEntry & {
          hadRecentInput?: boolean;
          value?: number;
        })[];
        for (const entry of shiftEntries) {
          if (!entry.hadRecentInput && typeof entry.value === 'number') {
            cls += entry.value;
          }
        }
      } catch {
        // unsupported entry types
      }

      const rawResources = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
      const resources = rawResources.slice(0, 120).map((r) => ({
        url: r.name,
        initiatorType: r.initiatorType || 'other',
        durationMs: Math.max(0, Math.round(r.duration)),
        transferSizeBytes: Math.max(0, Math.round(r.transferSize || 0)),
        encodedBodySizeBytes: Math.max(0, Math.round(r.encodedBodySize || 0)),
        startTimeMs: Math.max(0, Math.round(r.startTime)),
      }));

      return {
        webVitals: {
          lcpMs,
          cls: Math.round(cls * 1000) / 1000,
          inpMs: null,
          domContentLoadedMs: nav ? Math.round(nav.domContentLoadedEventEnd) : null,
          loadEventMs: nav ? Math.round(nav.loadEventEnd) : null,
        },
        htmlTransferSize: nav ? Math.max(0, Math.round(nav.transferSize || nav.encodedBodySize || 0)) : 0,
        resources,
      };
    });

    webVitals = perfData.webVitals;
    networkResources = perfData.resources.map((r) => ({
      ...r,
      responseStatus: responseStatusMap.get(r.url) ?? null,
    }));

    const bytesAcc = {
      html: perfData.htmlTransferSize,
      script: 0,
      css: 0,
      image: 0,
      other: 0,
      total: perfData.htmlTransferSize,
    };
    for (const r of networkResources) {
      const b = r.transferSizeBytes || r.encodedBodySizeBytes || 0;
      bytesAcc.total += b;
      const lowerUrl = r.url.toLowerCase();
      if (r.initiatorType === 'script' || /\.m?js(\?|$)/.test(lowerUrl)) bytesAcc.script += b;
      else if (r.initiatorType === 'link' && /\.css(\?|$)/.test(lowerUrl)) bytesAcc.css += b;
      else if (r.initiatorType === 'css' && /\.css(\?|$)/.test(lowerUrl)) bytesAcc.css += b;
      else if (r.initiatorType === 'img' || /\.(png|jpe?g|webp|gif|svg|avif|ico)(\?|$)/.test(lowerUrl)) bytesAcc.image += b;
      else bytesAcc.other += b;
    }
    transferBytes = bytesAcc;

    // Run real axe-core accessibility & contrast audit inside isolated page
    const axeSource = loadAxeCoreSource();
    if (axeSource && !params.signal?.aborted) {
      try {
        await page.addScriptTag({ content: axeSource });
        const axeRes = await page.evaluate(async () => {
          const w = window as unknown as {
            axe?: {
              run: (doc: Document, opts?: Record<string, unknown>) => Promise<{
                violations: {
                  id: string;
                  impact?: string | null;
                  help: string;
                  description: string;
                  helpUrl: string;
                  tags: string[];
                  nodes: { target: string[]; html: string; failureSummary?: string }[];
                }[];
                passes: unknown[];
                incomplete: unknown[];
              }>;
            };
          };
          if (!w.axe) return null;
          return w.axe.run(document, {
            runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'best-practice'] },
          });
        });
        if (axeRes) {
          axePassesCount = axeRes.passes?.length ?? 0;
          axeIncompleteCount = axeRes.incomplete?.length ?? 0;
          axeViolations = (axeRes.violations || []).slice(0, 30).map((v) => ({
            id: v.id,
            impact: v.impact ?? null,
            help: v.help,
            description: v.description,
            helpUrl: v.helpUrl,
            tags: v.tags || [],
            nodes: (v.nodes || []).slice(0, 6).map((n) => ({
              target: Array.isArray(n.target) ? n.target.map(String) : [],
              html: String(n.html || '').slice(0, 260),
              failureSummary: n.failureSummary ? String(n.failureSummary).slice(0, 300) : null,
            })),
          }));
        }
      } catch {
        // axe-core can fail on pages with strict CSP/eval restrictions — degrade gracefully without failing screenshots
      }
    }

    // Capture real screenshots at Desktop (1440×900), Tablet (768×1024), and Mobile (390×844)
    for (const vp of VIEWPORTS) {
      if (params.signal?.aborted) break;
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.waitForTimeout(200);

      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      if (overflow.scrollWidth > overflow.innerWidth + 2) {
        responsiveIssues.push({
          viewport: `${vp.name} (${vp.width}×${vp.height})`,
          scrollWidth: overflow.scrollWidth,
          innerWidth: overflow.innerWidth,
          overflowPx: overflow.scrollWidth - overflow.innerWidth,
        });
      }

      // Initial viewport PNG
      const vpBuf = await page.screenshot({ type: 'png', fullPage: false });
      capturedViewports.push(vp.name);
      artifacts.push({
        id: generateId('art'),
        workspaceId: params.workspaceId,
        projectId: params.projectId,
        assessmentId: params.assessmentId,
        kind: vp.kind,
        title: `${vp.name.charAt(0).toUpperCase() + vp.name.slice(1)} Viewport (${vp.width}×${vp.height})`,
        mimeType: 'image/png',
        width: vp.width,
        height: vp.height,
        viewport: `${vp.width}x${vp.height}`,
        dataBase64: vpBuf.toString('base64'),
        dataJson: { fullPage: false, url: params.url },
        caption: `Real headless Chromium viewport screenshot captured at ${vp.width}×${vp.height} from ${params.url}`,
        sourceEngine: 'playwright-chromium',
        evidenceBasis: 'observed',
        createdAt: new Date().toISOString(),
      });

      // Full-page desktop screenshot (bounded height to avoid huge payloads)
      if (vp.name === 'desktop') {
        const docHeight = await page.evaluate(() => Math.min(document.documentElement.scrollHeight, 6000));
        if (docHeight > vp.height + 80) {
          const fullBuf = await page.screenshot({
            type: 'png',
            fullPage: true,
            clip: { x: 0, y: 0, width: vp.width, height: docHeight },
          });
          artifacts.push({
            id: generateId('art'),
            workspaceId: params.workspaceId,
            projectId: params.projectId,
            assessmentId: params.assessmentId,
            kind: 'screenshot_desktop',
            title: `Desktop Full-Page (${vp.width}×${docHeight})`,
            mimeType: 'image/png',
            width: vp.width,
            height: docHeight,
            viewport: `${vp.width}x${docHeight}-full`,
            dataBase64: fullBuf.toString('base64'),
            dataJson: { fullPage: true, url: params.url },
            caption: `Full-page Chromium capture (${vp.width}×${docHeight}px) from ${params.url}`,
            sourceEngine: 'playwright-chromium',
            evidenceBasis: 'observed',
            createdAt: new Date().toISOString(),
          });
        }
      }
    }

    if (consoleErrors.length > 0) {
      artifacts.push({
        id: generateId('art'),
        workspaceId: params.workspaceId,
        projectId: params.projectId,
        assessmentId: params.assessmentId,
        kind: 'console_errors',
        title: `Browser Console Errors (${consoleErrors.length})`,
        mimeType: 'application/json',
        width: null,
        height: null,
        viewport: null,
        dataBase64: null,
        dataJson: { errors: consoleErrors },
        caption: 'Observed browser console errors, page errors, and warnings during page load.',
        sourceEngine: 'playwright-chromium',
        evidenceBasis: 'observed',
        createdAt: new Date().toISOString(),
      });
    }

    if (failedRequests.length > 0) {
      artifacts.push({
        id: generateId('art'),
        workspaceId: params.workspaceId,
        projectId: params.projectId,
        assessmentId: params.assessmentId,
        kind: 'network_failures',
        title: `Failed Network Requests (${failedRequests.length})`,
        mimeType: 'application/json',
        width: null,
        height: null,
        viewport: null,
        dataBase64: null,
        dataJson: { failures: failedRequests },
        caption: 'Observed failed or 4xx/5xx browser sub-resource requests.',
        sourceEngine: 'playwright-chromium',
        evidenceBasis: 'observed',
        createdAt: new Date().toISOString(),
      });
    }

    await context.close();
    return {
      result: {
        available: true,
        engine: 'playwright-chromium',
        reason: null,
        checkedAt,
        attemptedPaths,
        consoleErrors,
        failedRequests,
        webVitals,
        responsiveIssues,
        capturedViewports,
        axeViolations,
        axePassesCount,
        axeIncompleteCount,
        networkResources,
        transferBytes,
      },
      artifacts,
    };
  } catch (err) {
    return unavailable(
      err instanceof Error ? `Browser inspection failed: ${err.message}` : 'Browser inspection failed.',
    );
  } finally {
    if (browser) {
      await browser.close().catch(() => {
        // ignore close errors
      });
    }
  }
}
