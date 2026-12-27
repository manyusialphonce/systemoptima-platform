import dns from 'dns/promises';
import net from 'net';

function isPrivateIPv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((p) => Number.isNaN(p) || p < 0 || p > 255)) return true;
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 carrier-grade NAT
  if (a >= 224) return true; // multicast / reserved
  return false;
}

function isPrivateIPv6(ip: string): boolean {
  const normalized = ip.toLowerCase().trim().split('%')[0];
  if (normalized === '::1' || normalized === '::') return true;
  if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true; // ULA fc00::/7
  if (
    normalized.startsWith('fe8') ||
    normalized.startsWith('fe9') ||
    normalized.startsWith('fea') ||
    normalized.startsWith('feb')
  ) {
    return true; // fe80::/10 link-local
  }
  if (normalized.startsWith('ff')) return true; // multicast
  // IPv4-mapped IPv6 dotted form e.g. ::ffff:127.0.0.1
  if (normalized.startsWith('::ffff:')) {
    const rest = normalized.slice(7);
    if (net.isIPv4(rest)) return isPrivateIPv4(rest);
    // IPv4-mapped IPv6 hex form e.g. ::ffff:7f00:1 or 0:0:0:0:0:ffff:7f00:1
    const hexMatch = rest.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (hexMatch) {
      const hi = parseInt(hexMatch[1], 16);
      const lo = parseInt(hexMatch[2], 16);
      const v4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
      return isPrivateIPv4(v4);
    }
  }
  // Full expanded IPv4-mapped form e.g. 0:0:0:0:0:ffff:7f00:0001
  const fullMapped = normalized.match(/^(?:0+:){5}ffff:(.+)$/);
  if (fullMapped) {
    return isPrivateIPv6(`::ffff:${fullMapped[1]}`);
  }
  // 6to4 prefix 2002::/16 can embed private IPv4
  if (normalized.startsWith('2002:')) {
    const parts = normalized.split(':');
    if (parts.length >= 3) {
      const hi = parseInt(parts[1] || '0', 16);
      const lo = parseInt(parts[2] || '0', 16);
      if (!Number.isNaN(hi) && !Number.isNaN(lo)) {
        const v4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
        if (isPrivateIPv4(v4)) return true;
      }
    }
  }
  return false;
}

export function isBlockedIp(ip: string): boolean {
  const version = net.isIP(ip);
  if (version === 4) return isPrivateIPv4(ip);
  if (version === 6) return isPrivateIPv6(ip);
  return true;
}

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'metadata.google.internal',
  'metadata.goog',
  'kubernetes.default.svc',
]);

export interface SafeUrlValidationResult {
  url: URL;
  resolvedAddress: string;
  resolvedFamily: 4 | 6;
}

export async function validateOutboundUrl(rawUrl: string): Promise<SafeUrlValidationResult> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Invalid URL format.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http:// and https:// URLs are permitted.');
  }

  if (parsed.username || parsed.password) {
    throw new Error('Embedded credentials in URLs are not allowed.');
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!hostname || BLOCKED_HOSTNAMES.has(hostname) || hostname.endsWith('.local') || hostname.endsWith('.internal')) {
    throw new Error('Requests to local or internal hostnames are blocked.');
  }

  const ipVer = net.isIP(hostname);
  if (ipVer === 4 || ipVer === 6) {
    if (isBlockedIp(hostname)) {
      throw new Error('Requests to private, loopback, or reserved IP addresses are blocked.');
    }
    return { url: parsed, resolvedAddress: hostname, resolvedFamily: ipVer };
  }

  let lookups: { address: string; family: number }[];
  try {
    lookups = await dns.lookup(hostname, { all: true, verbatim: true });
  } catch {
    throw new Error(`Could not resolve hostname "${hostname}".`);
  }

  if (!lookups.length) {
    throw new Error(`Hostname "${hostname}" returned no DNS records.`);
  }

  for (const record of lookups) {
    if (isBlockedIp(record.address)) {
      throw new Error('Hostname resolves to a private, loopback, or reserved IP address and is blocked.');
    }
  }

  return {
    url: parsed,
    resolvedAddress: lookups[0].address,
    resolvedFamily: lookups[0].family === 6 ? 6 : 4,
  };
}
