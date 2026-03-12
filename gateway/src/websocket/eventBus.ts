import { WebSocketServer, WebSocket } from 'ws';
import { Server } from 'http';
import pino from 'pino';

const log = pino({ name: 'eventBus' });

let wss: WebSocketServer | null = null;

export function attachWebSocketServer(server: Server): void {
  wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (socket, req) => {
    log.info({ ip: req.socket.remoteAddress }, 'ws client connected');

    socket.on('error', (err) => log.warn({ err }, 'ws socket error'));
    socket.on('close', () => log.debug('ws client disconnected'));

    // Clients are read-only (receive events only)
    socket.on('message', () => {
      socket.close(1008, 'server is write-only');
    });
  });

  log.info('WebSocket event bus ready on /ws');
}

export function emit(event: string, data: Record<string, unknown>): void {
  if (!wss) return;

  const message = JSON.stringify({ event, data, ts: Date.now() });

  wss.clients.forEach((client) => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(message, (err) => {
        if (err) log.warn({ err, event }, 'ws send error');
      });
    }
  });
}
