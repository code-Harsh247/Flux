import http from 'http';
import express from 'express';
import pino from 'pino';

import { config } from './config';
import { authMiddleware } from './middleware/auth';
import { rateLimitMiddleware } from './middleware/rateLimit';
import { attachWebSocketServer } from './websocket/eventBus';
import { startAutoSettler } from './services/autoSettler';

import proxyRouter  from './routes/proxy';
import escrowRouter from './routes/escrow';
import agentRouter  from './routes/agent';

const log = pino({
  name: 'flux-gateway',
  level: config.logLevel,
  transport: process.env.NODE_ENV !== 'production'
    ? { target: 'pino-pretty', options: { colorize: true } }
    : undefined,
});

const app = express();

// ── Global middleware ────────────────────────────────────────────────────────
app.use(express.json({ limit: '1mb' }));

// Request logger
app.use((req, _res, next) => {
  log.debug({ method: req.method, path: req.path }, 'incoming');
  next();
});

// ── Routes ───────────────────────────────────────────────────────────────────

// Health check (no auth)
app.get('/health', (_req, res) => {
  res.json({ ok: true, service: 'flux-gateway', ts: Date.now() });
});

// Protected routes
app.use('/proxy',  rateLimitMiddleware, authMiddleware, proxyRouter);
app.use('/escrow', rateLimitMiddleware, authMiddleware, escrowRouter);
app.use('/agent',  agentRouter);

// 404 handler
app.use((_req, res) => {
  res.status(404).json({ error: 'not found' });
});

// Error handler
app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  log.error({ err }, 'unhandled error');
  res.status(500).json({ error: 'internal server error' });
});

// ── Server bootstrap ─────────────────────────────────────────────────────────
const server = http.createServer(app);

attachWebSocketServer(server);
startAutoSettler();

server.listen(config.port, () => {
  log.info(
    {
      port:    config.port,
      network: config.stacksNetwork,
      url:     config.stacksApiUrl,
    },
    `Flux Gateway listening on :${config.port}`
  );
});

export default app;
