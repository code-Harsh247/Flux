import { Router, Request, Response } from 'express';
import pino from 'pino';
import { v4 as uuidv4 } from 'uuid';
import { parseX402Response } from '../services/x402Parser';
import { checkPolicy } from '../services/policyChecker';
import { lockEscrow } from '../services/escrowClient';
import { emit } from '../websocket/eventBus';

const router = Router();
const log = pino({ name: 'proxy' });

// Hop-by-hop headers that must never be forwarded
const HOP_BY_HOP = new Set([
  'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization',
  'te', 'trailers', 'transfer-encoding', 'upgrade',
]);

// SSRF protection: block requests that target private/loopback addresses
function isPrivateUrl(urlString: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(urlString);
  } catch {
    return true;
  }

  if (!['http:', 'https:'].includes(parsed.protocol)) return true;

  const h = parsed.hostname.toLowerCase();
  if (h === 'localhost') return true;
  if (h === '::1') return true;
  if (h.endsWith('.local') || h.endsWith('.internal')) return true;
  // AWS / GCP metadata services
  if (h === '169.254.169.254' || h === 'metadata.google.internal') return true;
  // Private IPv4 ranges
  if (/^127\./.test(h)) return true;
  if (/^10\./.test(h)) return true;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(h)) return true;
  if (/^192\.168\./.test(h)) return true;
  if (/^169\.254\./.test(h)) return true;

  return false;
}

function sanitizeHeaders(headers: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers)) {
    if (!HOP_BY_HOP.has(k.toLowerCase())) {
      out[k] = v;
    }
  }
  return out;
}

async function forwardRequest(
  method: string,
  url: string,
  headers: Record<string, string>,
  body: string | null
): Promise<globalThis.Response> {
  const fetchOpts: RequestInit = {
    method,
    headers: sanitizeHeaders(headers),
    ...(body ? { body } : {}),
    // Prevent redirect following to avoid SSRF via redirects to internal endpoints
    redirect: 'manual',
  };
  return fetch(url, fetchOpts);
}

/**
 * POST /proxy
 *
 * Body: { method, url, headers?, body? }
 * Auth headers on the proxy request itself: X-Flux-Agent-ID, X-Flux-Signature, X-Flux-Timestamp
 */
router.post('/', async (req: Request, res: Response): Promise<void> => {
  const requestId = uuidv4();
  const agentId   = (req as any).agentId as string;

  const { method, url, headers = {}, body = null } = req.body as {
    method?: string;
    url?: string;
    headers?: Record<string, string>;
    body?: string | null;
  };

  if (!method || !url) {
    res.status(400).json({ error: 'method and url are required', requestId });
    return;
  }

  const allowedMethods = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'];
  if (!allowedMethods.includes(method.toUpperCase())) {
    res.status(400).json({ error: `method not allowed: ${method}`, requestId });
    return;
  }

  if (isPrivateUrl(url)) {
    log.warn({ url, requestId }, 'blocked private/internal URL');
    res.status(400).json({ error: 'target URL is not allowed', requestId });
    return;
  }

  log.info({ requestId, agentId, method, url }, 'proxy request');

  // ── Step 1: Forward request to vendor ──────────────────────────────────────
  let vendorResponse: globalThis.Response; // use globalThis.Response to avoid collision with Express Response
  try {
    vendorResponse = await forwardRequest(method.toUpperCase(), url, headers, body);
  } catch (err) {
    log.error({ err, requestId }, 'vendor request failed');
    res.status(502).json({ error: 'vendor unreachable', requestId });
    return;
  }

  // ── Step 2: Non-402 responses pass straight through ────────────────────────
  if (vendorResponse.status !== 402) {
    const responseBody = await vendorResponse.text();
    res
      .status(vendorResponse.status)
      .set('Content-Type', vendorResponse.headers.get('Content-Type') ?? 'application/octet-stream')
      .send(responseBody);
    return;
  }

  // ── Step 3: x402 flow ──────────────────────────────────────────────────────
  let rawPayload: unknown;
  try {
    rawPayload = await vendorResponse.json();
  } catch {
    res.status(402).json({ error: 'invalid_x402_payload', detail: 'non-JSON 402 body', requestId });
    return;
  }

  const parsed = parseX402Response(rawPayload);
  if (!parsed.ok) {
    log.warn({ requestId, error: parsed.error }, 'x402 parse failed');
    res.status(402).json({ error: 'invalid_x402_payload', detail: parsed.error, requestId });
    return;
  }

  const { payload } = parsed;
  const amount = BigInt(payload.amount);

  // ── Step 4: Policy check ───────────────────────────────────────────────────
  const policy = await checkPolicy(agentId, amount, payload.recipient);
  if (!policy.allowed) {
    log.info({ requestId, agentId, reason: policy.error }, 'policy rejected');
    emit('policy:rejected', { agentId, reason: policy.error ?? 'unknown', amount: amount.toString(), vendor: payload.recipient });
    res.status(402).json({ error: 'policy_rejected', detail: policy.error, requestId });
    return;
  }

  // ── Step 5: Lock escrow ────────────────────────────────────────────────────
  let lockResult: { escrowId: string; txId: string };
  try {
    lockResult = await lockEscrow({
      agentId,
      vendor: payload.recipient,
      amount,
      memo: payload.memo,
    });
  } catch (err) {
    log.error({ err, requestId }, 'escrow lock failed');
    res.status(503).json({ error: 'blockchain_unavailable', requestId });
    return;
  }

  emit('escrow:locked', {
    escrowId: lockResult.escrowId,
    agentId,
    vendor: payload.recipient,
    amount: amount.toString(),
    memo: payload.memo,
    txId: lockResult.txId,
  });

  // ── Step 6: Re-request with payment proof ──────────────────────────────────
  const paymentHeaders: Record<string, string> = {
    ...headers,
    Authorization:        `Flux-Payment ${lockResult.txId}`,
    'X-Flux-Escrow-ID':   lockResult.escrowId,
    'X-Flux-Agent-ID':    agentId,
  };

  let paidResponse: globalThis.Response;
  try {
    paidResponse = await forwardRequest(method.toUpperCase(), url, paymentHeaders, body);
  } catch (err) {
    log.error({ err, requestId }, 'vendor re-request failed after payment');
    res.status(502).json({ error: 'vendor unreachable_after_payment', escrowId: lockResult.escrowId, requestId });
    return;
  }

  // ── Step 7: Forward final response to agent ────────────────────────────────
  const finalBody = await paidResponse.text();
  res
    .status(paidResponse.status)
    .set('Content-Type', paidResponse.headers.get('Content-Type') ?? 'application/octet-stream')
    .set('X-Flux-Escrow-ID', lockResult.escrowId)
    .set('X-Flux-Payment-Status', 'pending')
    .send(finalBody);
});

export default router;
