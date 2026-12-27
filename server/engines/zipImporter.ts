import AdmZip from 'adm-zip';
import type { StoredFileSnapshot } from '../../src/shared/types.js';
import { APP_CONFIG } from '../config.js';
import { redactEnvContent, redactSecrets } from '../security/crypto.js';

const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  '.next',
  'coverage',
  '__pycache__',
  '.venv',
  'venv',
  'target',
  'vendor',
  '.cache',
]);

const BINARY_EXTS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.svgz',
  '.pdf', '.zip', '.gz', '.tar', '.7z', '.rar',
  '.woff', '.woff2', '.ttf', '.eot', '.otf',
  '.mp3', '.mp4', '.wav', '.avi', '.mov', '.webm',
  '.exe', '.dll', '.so', '.dylib', '.bin', '.class', '.jar', '.pyc', '.wasm',
  '.sqlite', '.db', '.lockb',
]);

export function normalizeZipEntryPath(rawPath: string): string | null {
  const posix = rawPath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!posix || posix.includes('\0')) return null;
  const segments = posix.split('/').filter(Boolean);
  if (segments.some((s) => s === '..' || s === '.')) {
    return null; // Reject path traversal
  }
  return segments.join('/');
}

function shouldSkipPath(normPath: string): boolean {
  const parts = normPath.split('/');
  if (parts.some((p) => SKIP_DIRS.has(p))) return true;
  const lower = normPath.toLowerCase();
  for (const ext of BINARY_EXTS) {
    if (lower.endsWith(ext)) return true;
  }
  return false;
}

export interface ZipExtractionResult {
  files: StoredFileSnapshot[];
  skippedCount: number;
  warnings: string[];
}

export function extractZipSafely(
  buffer: Buffer,
  options?: { redactBeforeReturn?: boolean },
): ZipExtractionResult {
  const redactBeforeReturn = options?.redactBeforeReturn ?? true;
  if (buffer.length > APP_CONFIG.maxZipBytes) {
    throw new Error(`ZIP archive exceeds maximum allowed size (${Math.round(APP_CONFIG.maxZipBytes / 1024 / 1024)} MB).`);
  }

  let zip: AdmZip;
  try {
    zip = new AdmZip(buffer);
  } catch {
    throw new Error('Uploaded file is not a valid ZIP archive.');
  }

  const entries = zip.getEntries();
  if (entries.length > APP_CONFIG.maxZipEntries) {
    throw new Error(`ZIP archive contains too many entries (${entries.length} > ${APP_CONFIG.maxZipEntries}).`);
  }

  const warnings: string[] = [];
  let totalUncompressed = 0;
  let actualTotalBytes = 0;
  let skippedCount = 0;
  const files: StoredFileSnapshot[] = [];

  // Detect common top-level wrapper folder (e.g. repo-main/)
  const fileEntryNames = entries
    .filter((e) => !e.isDirectory)
    .map((e) => normalizeZipEntryPath(e.entryName))
    .filter((p): p is string => Boolean(p));

  let commonPrefix = '';
  if (fileEntryNames.length > 0) {
    const firstRoot = fileEntryNames[0].split('/')[0];
    if (
      firstRoot &&
      fileEntryNames.every((p) => p.includes('/') && p.startsWith(`${firstRoot}/`))
    ) {
      commonPrefix = `${firstRoot}/`;
    }
  }

  for (const entry of entries) {
    if (entry.isDirectory) continue;

    // Reject POSIX symlinks (external file attributes upper nibble 0xA)
    const unixMode = (entry.header.attr >>> 16) & 0xf000;
    if (unixMode === 0xa000) {
      warnings.push(`Skipped symbolic link entry: ${entry.entryName}`);
      skippedCount += 1;
      continue;
    }

    const normalized = normalizeZipEntryPath(entry.entryName);
    if (!normalized) {
      throw new Error(`Rejected unsafe path inside ZIP archive: ${entry.entryName}`);
    }

    const declaredSize = entry.header.size || 0;
    const compressedSize = Math.max(1, entry.header.compressedSize || 1);
    if (declaredSize > 1024 * 1024 && declaredSize / compressedSize > APP_CONFIG.maxZipCompressionRatio) {
      throw new Error(`Rejected ZIP archive: suspicious compression ratio detected on "${normalized}".`);
    }

    totalUncompressed += declaredSize;
    if (totalUncompressed > APP_CONFIG.maxZipUncompressedBytes) {
      throw new Error(
        `Rejected ZIP archive: uncompressed size exceeds limit (${Math.round(APP_CONFIG.maxZipUncompressedBytes / 1024 / 1024)} MB).`,
      );
    }

    const strippedPath = commonPrefix && normalized.startsWith(commonPrefix)
      ? normalized.slice(commonPrefix.length)
      : normalized;

    if (!strippedPath || shouldSkipPath(strippedPath)) {
      skippedCount += 1;
      continue;
    }

    if (files.length >= APP_CONFIG.maxFilesAnalyzed) {
      skippedCount += 1;
      if (!warnings.some((w) => w.includes('File analysis cap'))) {
        warnings.push(`File analysis cap reached (${APP_CONFIG.maxFilesAnalyzed} files). Remaining files were skipped.`);
      }
      continue;
    }

    if (declaredSize > APP_CONFIG.maxSingleFileBytes) {
      skippedCount += 1;
      warnings.push(`Skipped large file (${Math.round(declaredSize / 1024)} KB): ${strippedPath}`);
      continue;
    }

    const data = entry.getData();
    actualTotalBytes += data.length;
    if (actualTotalBytes > APP_CONFIG.maxZipUncompressedBytes) {
      throw new Error(
        `Rejected ZIP archive: actual uncompressed data exceeds limit (${Math.round(APP_CONFIG.maxZipUncompressedBytes / 1024 / 1024)} MB).`,
      );
    }
    if (data.length > 1024 * 1024 && data.length / compressedSize > APP_CONFIG.maxZipCompressionRatio) {
      throw new Error(`Rejected ZIP archive: suspicious actual compression ratio detected on "${strippedPath}".`);
    }
    if (data.length > APP_CONFIG.maxSingleFileBytes) {
      skippedCount += 1;
      continue;
    }

    // Heuristic binary detection (null byte in first 1024 bytes)
    const sample = data.subarray(0, 1024);
    if (sample.includes(0)) {
      skippedCount += 1;
      continue;
    }

    const isDotEnv = /(^|\/)\.env(\.|$)/i.test(strippedPath) && !strippedPath.endsWith('.example');
    const rawText = data.toString('utf8');
    // Always redact .env values immediately; optionally defer non-.env redaction strictly for in-memory secret scanning
    const safeContent = isDotEnv
      ? redactEnvContent(rawText)
      : redactBeforeReturn
        ? redactSecrets(rawText)
        : rawText;

    files.push({
      path: strippedPath,
      content: safeContent,
      size: data.length,
    });
  }

  return { files, skippedCount, warnings };
}
