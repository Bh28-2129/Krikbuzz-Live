import type { Server as HttpServer } from 'node:http';
import { URL } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';
import type { WsServerMessage } from '@krikbuzz/shared';
import type { AppRepository } from '../repositories/interfaces.js';
import type { EventBus } from '../services/pubsub.js';
import { logger } from '../utils/logger.js';

interface ExtendedWebSocket extends WebSocket {
  isAlive: boolean;
  matchId: string;
}

const MAX_BUFFERED_BYTES = 1024 * 1024; // 1 MB backpressure guard per client
const HEARTBEAT_INTERVAL_MS = 25000;

/**
 * Native RFC 6455 WebSocket server mounted at `/ws`.
 *
 * Implements the replay / live synchronization barrier:
 * 1. Parse `matchId` and `since` query parameters.
 * 2. Subscribe immediately to the match's live event stream BEFORE reading the DB.
 * 3. Buffer any incoming live messages while replaying persisted history.
 * 4. Query all persisted balls with `seq > since` in ascending order.
 * 5. Replay them sequentially, tracking `highestSentSeq`.
 * 6. Drain buffered live messages, dropping any with `seq <= highestSentSeq`
 *    (zero duplicates, strict ordering).
 * 7. Flip barrier open so subsequent live messages stream directly.
 */
export function attachWebSocketServer(
  httpServer: HttpServer,
  repo: AppRepository,
  eventBus: EventBus,
  defaultMatchId: string,
): { wss: WebSocketServer; close: () => Promise<void> } {
  const wss = new WebSocketServer({
    server: httpServer,
    path: '/ws',
    perMessageDeflate: false, // better CPU throughput at high fan counts
    maxPayload: 64 * 1024,
  });

  const safeSend = (ws: WebSocket, msg: WsServerMessage): boolean => {
    if (ws.readyState !== WebSocket.OPEN) return false;
    if (ws.bufferedAmount > MAX_BUFFERED_BYTES) {
      logger.warn('Dropping slow WebSocket client due to backpressure', {
        bufferedAmount: ws.bufferedAmount,
      });
      ws.close(1013, 'Slow consumer');
      return false;
    }
    try {
      ws.send(JSON.stringify(msg));
      return true;
    } catch {
      return false;
    }
  };

  const heartbeat = setInterval(() => {
    for (const client of wss.clients) {
      const ws = client as ExtendedWebSocket;
      if (!ws.isAlive) {
        ws.terminate();
        continue;
      }
      ws.isAlive = false;
      ws.ping();
    }
  }, HEARTBEAT_INTERVAL_MS);
  heartbeat.unref?.();

  wss.on('connection', async (rawWs, req) => {
    const ws = rawWs as ExtendedWebSocket;
    ws.isAlive = true;

    let matchId = defaultMatchId;
    let since = 0;

    try {
      const parsedUrl = new URL(req.url || '/ws', 'http://localhost');
      const mParam = parsedUrl.searchParams.get('matchId');
      if (mParam && mParam.trim()) {
        matchId = mParam.trim();
      }
      const sinceParam = parsedUrl.searchParams.get('since');
      if (sinceParam !== null && sinceParam !== '') {
        const n = Number(sinceParam);
        if (!Number.isFinite(n) || n < 0 || !Number.isInteger(n)) {
          safeSend(ws, {
            type: 'error',
            code: 'INVALID_SINCE',
            message: 'Query parameter "since" must be a non-negative integer.',
          });
          ws.close(1008, 'Invalid since parameter');
          return;
        }
        since = n;
      }
    } catch {
      ws.close(1008, 'Malformed WebSocket URL');
      return;
    }

    ws.matchId = matchId;

    // Step 2: synchronization barrier state
    let replaying = true;
    let highestBallSeq = since;
    const queuedLiveMessages: WsServerMessage[] = [];

    const deliverLiveMessage = (msg: WsServerMessage) => {
      if (msg.type === 'ball') {
        if (msg.seq <= highestBallSeq) {
          return; // Deduplicate / enforce monotonic sequence order
        }
        highestBallSeq = msg.seq;
      }
      safeSend(ws, msg);
    };

    const unsubscribe = eventBus.subscribe(matchId, ({ payload }) => {
      if (ws.readyState !== WebSocket.OPEN) return;
      if (replaying) {
        queuedLiveMessages.push(payload);
      } else {
        deliverLiveMessage(payload);
      }
    });

    ws.on('pong', () => {
      ws.isAlive = true;
    });

    ws.on('message', (data) => {
      try {
        const text = data.toString();
        const parsed = JSON.parse(text) as { type?: string };
        if (parsed.type === 'ping') {
          safeSend(ws, { type: 'pong', ts: Date.now() });
        }
      } catch {
        // Ignore malformed client heartbeats
      }
    });

    ws.on('close', () => {
      unsubscribe();
    });

    ws.on('error', () => {
      unsubscribe();
    });

    try {
      const match = await repo.getMatchById(matchId);
      if (!match) {
        safeSend(ws, {
          type: 'error',
          code: 'MATCH_NOT_FOUND',
          message: `Match '${matchId}' not found.`,
        });
        unsubscribe();
        ws.close(1008, 'Match not found');
        return;
      }

      // Step 4 & 5: replay persisted balls strictly greater than `since` in paginated ascending batches
      const REPLAY_BATCH_SIZE = 5000;
      let cursor = since;
      let replayedCount = 0;
      while (ws.readyState === WebSocket.OPEN) {
        const batch = await repo.getBallsSince(matchId, cursor, REPLAY_BATCH_SIZE);
        if (batch.length === 0) break;
        for (const ball of batch) {
          if (ws.readyState !== WebSocket.OPEN) break;
          if (ball.seq > highestBallSeq) {
            highestBallSeq = ball.seq;
            replayedCount += 1;
            safeSend(ws, {
              type: 'ball',
              seq: ball.seq,
              ball,
            });
          }
          cursor = Math.max(cursor, ball.seq);
        }
        if (batch.length < REPLAY_BATCH_SIZE) break;
      }

      // Step 6: drain queued live messages in FIFO arrival order, deduplicating any ball already replayed
      const pending = queuedLiveMessages.splice(0, queuedLiveMessages.length);
      for (const msg of pending) {
        if (ws.readyState !== WebSocket.OPEN) break;
        deliverLiveMessage(msg);
      }

      // Step 7: open barrier for real-time streaming
      replaying = false;

      if (ws.readyState === WebSocket.OPEN) {
        safeSend(ws, {
          type: 'replay_complete',
          matchId,
          lastSeq: highestBallSeq,
          replayedCount,
        });
      }
    } catch (err) {
      logger.error('WebSocket replay failed', {
        matchId,
        since,
        error: err instanceof Error ? err.message : String(err),
      });
      unsubscribe();
      if (ws.readyState === WebSocket.OPEN) {
        safeSend(ws, {
          type: 'error',
          code: 'REPLAY_FAILED',
          message: 'Failed to replay missed deliveries.',
        });
        ws.close(1011, 'Replay failed');
      }
    }
  });

  const close = async () => {
    clearInterval(heartbeat);
    for (const client of wss.clients) {
      client.close(1001, 'Server shutting down');
    }
    await new Promise<void>((resolve) => wss.close(() => resolve()));
  };

  return { wss, close };
}
