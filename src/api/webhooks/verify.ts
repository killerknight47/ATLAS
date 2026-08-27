/**
 * HMAC verification for DML webhook triggers.
 *
 * The signature is computed over canonical fields — HMAC(secret,
 * `${timestamp}.${uid}.${goal}`) — rather than the raw request body, so
 * verification does not depend on JSON key ordering or Express body parsing.
 * The timestamp window (±5 min) bounds replay attacks.
 */
import crypto from 'crypto';

const MAX_SKEW_MS = 5 * 60_000;

export interface WebhookVerification {
  ok: boolean;
  reason?: string;
}

export function signWebhookPayload(secret: string, timestamp: number, uid: string, goal: string): string {
  return crypto.createHmac('sha256', secret).update(`${timestamp}.${uid}.${goal}`).digest('hex');
}

export function verifyWebhookSignature(
  secret: string,
  timestampHeader: string | undefined,
  signatureHeader: string | undefined,
  uid: string,
  goal: string,
  now = Date.now()
): WebhookVerification {
  if (!timestampHeader || !signatureHeader) {
    return { ok: false, reason: 'Missing X-DML-Timestamp or X-DML-Signature header.' };
  }
  const timestamp = Number(timestampHeader);
  if (!Number.isFinite(timestamp)) {
    return { ok: false, reason: 'X-DML-Timestamp must be epoch milliseconds.' };
  }
  if (Math.abs(now - timestamp) > MAX_SKEW_MS) {
    return { ok: false, reason: 'Timestamp outside the ±5 minute acceptance window.' };
  }
  const expected = signWebhookPayload(secret, timestamp, uid, goal);
  const provided = signatureHeader.replace(/^sha256=/, '');
  const a = Buffer.from(expected, 'hex');
  const b = Buffer.from(provided, 'hex');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { ok: false, reason: 'Signature mismatch.' };
  }
  return { ok: true };
}
