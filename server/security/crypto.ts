import crypto from 'crypto';

// Uses env secret when configured; otherwise creates a fresh CSPRNG key in memory per boot.
const EPHEMERAL_SESSION_SECRET = crypto.randomBytes(32).toString('hex');

let warnedMissingSessionSecret = false;
function getSessionSecret(): string {
  const configured = process.env.SESSION_SECRET?.trim();
  if (configured && configured.length >= 16) {
    return configured;
  }
  if (process.env.NODE_ENV === 'production' && !warnedMissingSessionSecret) {
    warnedMissingSessionSecret = true;
    console.warn(
      JSON.stringify({
        level: 'warn',
        event: 'security.ephemeral_session_secret',
        message:
          'SESSION_SECRET is not set (or shorter than 16 characters). Using an ephemeral per-process key; sessions will reset on restart or across multiple instances.',
        timestamp: new Date().toISOString(),
      }),
    );
  }
  return EPHEMERAL_SESSION_SECRET;
}

export function generateId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(10).toString('hex')}`;
}

export function generateOpaqueToken(bytes = 24): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function hashOpaqueToken(token: string): string {
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

export function hashPassword(password: string, existingSalt?: string): { hash: string; salt: string } {
  const salt = existingSalt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash: derived, salt };
}

export function verifyPassword(password: string, storedHash: string, salt: string): boolean {
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(storedHash, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

export interface SessionPayload {
  uid: string;
  email: string;
  exp: number;
  tv?: number;
}

export function signSessionToken(payload: SessionPayload): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string): SessionPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');

  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload;
    if (!parsed.uid || !parsed.exp || Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

const SECRET_REDACTION_PATTERNS: RegExp[] = [
  /AKIA[0-9A-Z]{16}/g,
  /gh[pousr]_[A-Za-z0-9_]{20,}/g,
  /sk-[A-Za-z0-9_-]{20,}/g,
  /sk_(?:live|test)_[A-Za-z0-9]{16,}/g,
  /xox[baprs]-[A-Za-z0-9-]{10,}/g,
  /AIza[0-9A-Za-z_-]{30,}/g,
  /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----[\s\S]*?-----END (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----/g,
  /((?:password|passwd|secret|api[_-]?key|access[_-]?token|auth[_-]?token|private[_-]?key)\s*[:=]\s*["'])([^"'\r\n]{6,})(["'])/gi,
];

export function redactSecrets(input: string): string {
  let output = input;
  for (const pattern of SECRET_REDACTION_PATTERNS) {
    output = output.replace(pattern, (match, prefix?: string, value?: string, suffix?: string) => {
      if (prefix && value && suffix) {
        return `${prefix}[REDACTED:${value.length}chars]${suffix}`;
      }
      if (match.startsWith('-----BEGIN')) {
        return '[REDACTED PRIVATE KEY BLOCK]';
      }
      return `${match.slice(0, 4)}[REDACTED]`;
    });
  }
  return output;
}

export function redactEnvContent(rawText: string): string {
  return rawText
    .split(/\r?\n/)
    .map((line) => {
      const idx = line.indexOf('=');
      if (idx > 0 && !line.trimStart().startsWith('#')) {
        return `${line.slice(0, idx)}=[REDACTED_ENV_VALUE]`;
      }
      return line;
    })
    .join('\n');
}

export function slugify(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'workspace'
  );
}
