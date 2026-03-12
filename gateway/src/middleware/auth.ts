import { Request, Response, NextFunction } from 'express';
import { createHash } from 'crypto';
import { secp256k1 } from '@noble/curves/secp256k1';
import { getAgentPublicKey } from '../services/policyChecker';
import { config } from '../config';
import pino from 'pino';

const log = pino({ name: 'auth' });

// Replay-attack window: reject timestamps older than 30 seconds
const TIMESTAMP_TOLERANCE_SEC = 30;

function buildSignedMessage(method: string, url: string, timestamp: string): Uint8Array {
  const raw = `${method.toUpperCase()}:${url}:${timestamp}`;
  return createHash('sha256').update(raw).digest();
}

export async function authMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  if (config.skipAuth) {
    // Attach a dev agent id so downstream handlers work
    (req as any).agentId = (req.headers['x-flux-agent-id'] as string) ?? 'dev-agent';
    next();
    return;
  }

  const agentId    = req.headers['x-flux-agent-id'] as string | undefined;
  const signature  = req.headers['x-flux-signature'] as string | undefined;
  const timestamp  = req.headers['x-flux-timestamp'] as string | undefined;

  if (!agentId || !signature || !timestamp) {
    res.status(401).json({ error: 'missing auth headers' });
    return;
  }

  // Timestamp freshness check
  const ts = parseInt(timestamp, 10);
  if (isNaN(ts) || Math.abs(Math.floor(Date.now() / 1000) - ts) > TIMESTAMP_TOLERANCE_SEC) {
    res.status(401).json({ error: 'timestamp out of window' });
    return;
  }

  // Fetch public key from chain
  const pubKeyHex = await getAgentPublicKey(agentId);
  if (!pubKeyHex) {
    res.status(401).json({ error: 'agent not found' });
    return;
  }

  // Verify secp256k1 signature
  const msgHash = buildSignedMessage(
    req.method,
    (req.body?.url as string) ?? req.path,
    timestamp
  );

  try {
    const sigBytes = Buffer.from(signature, 'hex');
    const valid = secp256k1.verify(sigBytes, msgHash, Buffer.from(pubKeyHex, 'hex'));
    if (!valid) {
      res.status(401).json({ error: 'invalid signature' });
      return;
    }
  } catch (err) {
    log.warn({ err, agentId }, 'signature verification error');
    res.status(401).json({ error: 'invalid signature' });
    return;
  }

  (req as any).agentId = agentId;
  next();
}
