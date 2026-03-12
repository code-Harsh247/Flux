import { Request, Response, NextFunction } from 'express';

interface Bucket {
  count: number;
  resetAt: number;
}

const WINDOW_MS = 60_000; // 1-minute sliding window
const MAX_REQUESTS = 120; // requests per window per agent

const store = new Map<string, Bucket>();

// Cleanup stale buckets every 5 minutes
setInterval(() => {
  const now = Date.now();
  for (const [key, bucket] of store) {
    if (now > bucket.resetAt) store.delete(key);
  }
}, 5 * 60_000);

export function rateLimitMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const agentId = (req as any).agentId as string | undefined;
  // If no agent id yet (auth hasn't run), limit by IP
  const key = agentId ?? req.ip ?? 'unknown';

  const now = Date.now();
  let bucket = store.get(key);

  if (!bucket || now > bucket.resetAt) {
    bucket = { count: 1, resetAt: now + WINDOW_MS };
    store.set(key, bucket);
    next();
    return;
  }

  bucket.count += 1;

  if (bucket.count > MAX_REQUESTS) {
    res.setHeader('Retry-After', String(Math.ceil((bucket.resetAt - now) / 1000)));
    res.status(429).json({ error: 'rate limit exceeded' });
    return;
  }

  next();
}
