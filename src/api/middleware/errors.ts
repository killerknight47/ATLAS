import { Request, Response, NextFunction } from 'express';

export type ApiErrorCode =
  | 'AUTH_REQUIRED'
  | 'AUTH_INVALID'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'PAYLOAD_TOO_LARGE'
  | 'RATE_LIMITED'
  | 'VALIDATION_FAILED'
  | 'INTERNAL_ERROR';

const SENSITIVE_FIELDS = new Set([
  'geminiKey',
  'groqKey',
  'openRouterKey',
  'openAIKey',
  'cloudflareKey',
  'cloudflareAccountId',
  'customOpenAIProviders',
  'apiKey',
  'apiKeys',
  'authorization',
  'token',
  'idToken',
  'password',
  'secret',
]);

/** Redacts sensitive fields from arbitrary structures before logging. */
export function sanitizeForLogging(value: any, depth = 0): any {
  if (value === null || value === undefined || depth > 4) return value;
  if (Array.isArray(value)) return value.map((v) => sanitizeForLogging(v, depth + 1));
  if (typeof value === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = SENSITIVE_FIELDS.has(k) ? '[REDACTED]' : sanitizeForLogging(v, depth + 1);
    }
    return out;
  }
  return value;
}

export function apiError(
  res: Response,
  status: number,
  code: ApiErrorCode,
  message: string,
  requestId?: string
): void {
  res.status(status).json({
    error: { code, message },
    requestId: requestId || 'unknown',
  });
}

/**
 * Express error handler: clean 413 for oversized bodies, structured 500
 * otherwise. Never leaks stack traces or raw exception objects.
 */
export function errorHandler(err: any, req: Request, res: Response, _next: NextFunction): void {
  const requestId = req.atlasContext?.requestId || 'unknown';
  if (err?.type === 'entity.too.large' || err?.status === 413) {
    apiError(res, 413, 'PAYLOAD_TOO_LARGE', 'Request payload exceeds the allowed size limit.', requestId);
    return;
  }
  if (err?.type === 'entity.parse.failed' || (err instanceof SyntaxError && (err as any)?.status === 400)) {
    apiError(res, 400, 'VALIDATION_FAILED', 'Malformed JSON request body.', requestId);
    return;
  }
  console.error('[ATLAS API ERROR]', sanitizeForLogging({ message: err?.message, type: err?.type, requestId }));
  apiError(res, 500, 'INTERNAL_ERROR', 'An internal error occurred while processing the request.', requestId);
}
