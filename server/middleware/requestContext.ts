import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';

export interface RequestWithId extends Request {
  requestId?: string;
}

const SAFE_REQ_ID_REGEX = /^[a-zA-Z0-9._-]{8,64}$/;

/**
 * Assigns a correlation ID (X-Request-Id) to every request and emits concise
 * structured JSON access logs for /api/* routes without logging credentials,
 * tokens, query strings, emails, or request bodies.
 */
export function requestContextMiddleware(
  req: RequestWithId,
  res: Response,
  next: NextFunction,
): void {
  const incoming = req.headers['x-request-id'];
  const requestId =
    typeof incoming === 'string' && SAFE_REQ_ID_REGEX.test(incoming.trim())
      ? incoming.trim()
      : crypto.randomUUID();

  req.requestId = requestId;
  res.setHeader('X-Request-Id', requestId);

  const start = process.hrtime.bigint();
  res.on('finish', () => {
    if (!req.path.startsWith('/api/')) return;
    if (process.env.NODE_ENV === 'test' && process.env.LOG_TEST_REQUESTS !== '1') return;
    const durationMs = Number(process.hrtime.bigint() - start) / 1_000_000;
    const entry = {
      level: res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info',
      event: 'http.request',
      requestId,
      method: req.method,
      path: req.path,
      status: res.statusCode,
      durationMs: Math.round(durationMs * 100) / 100,
      timestamp: new Date().toISOString(),
    };
    console.log(JSON.stringify(entry));
  });

  next();
}
