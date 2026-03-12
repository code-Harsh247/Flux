import { X402PayloadSchema, X402Payload } from '../types/x402';

export type ParseResult =
  | { ok: true; payload: X402Payload }
  | { ok: false; error: string };

// Basic Stacks principal pattern: starts with S, followed by T/M/P and ~30-40 base58 chars
const STACKS_PRINCIPAL_RE = /^S[TMP][0-9A-Z]{30,45}(\.[\w-]+)?$/;

export function parseX402Response(body: unknown): ParseResult {
  if (typeof body !== 'object' || body === null) {
    return { ok: false, error: 'response body is not a JSON object' };
  }

  const result = X402PayloadSchema.safeParse(body);
  if (!result.success) {
    return {
      ok: false,
      error: result.error.issues.map(i => `${i.path.join('.')}: ${i.message}`).join('; '),
    };
  }

  const payload = result.data;

  if (Math.floor(Date.now() / 1000) > payload.expiry) {
    return { ok: false, error: 'x402 payload has expired' };
  }

  if (!STACKS_PRINCIPAL_RE.test(payload.recipient)) {
    return { ok: false, error: `invalid Stacks principal: ${payload.recipient}` };
  }

  const amount = BigInt(payload.amount);
  if (amount <= 0n) {
    return { ok: false, error: 'amount must be greater than zero' };
  }

  return { ok: true, payload };
}
