import WebSocket from 'ws';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { WsServerMessage } from '@krikbuzz/shared';
import { createTestApp, type TestAppContext } from './helpers.js';

function openWs(url: string): Promise<{
  ws: WebSocket;
  messages: WsServerMessage[];
  waitFor: (predicate: (msgs: WsServerMessage[]) => boolean, timeoutMs?: number) => Promise<void>;
  close: () => Promise<void>;
}> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const messages: WsServerMessage[] = [];
    const waiters: Array<() => void> = [];

    ws.on('message', (data) => {
      const parsed = JSON.parse(data.toString()) as WsServerMessage;
      messages.push(parsed);
      for (let i = waiters.length - 1; i >= 0; i--) {
        waiters[i]();
      }
    });

    ws.on('open', () => {
      resolve({
        ws,
        messages,
        waitFor: (predicate, timeoutMs = 4000) =>
          new Promise((res, rej) => {
            if (predicate(messages)) return res();
            const timer = setTimeout(() => {
              rej(
                new Error(
                  `WS waitFor timeout. Received ${messages.length} messages: ${JSON.stringify(
                    messages.map((m) => (m.type === 'ball' ? `ball#${m.seq}` : m.type)),
                  )}`,
                ),
              );
            }, timeoutMs);
            const check = () => {
              if (predicate(messages)) {
                clearTimeout(timer);
                res();
              }
            };
            waiters.push(check);
          }),
        close: () =>
          new Promise((res) => {
            if (ws.readyState === WebSocket.CLOSED) return res();
            ws.once('close', () => res());
            ws.close();
          }),
      });
    });

    ws.on('error', reject);
  });
}

describe('Native WebSocket Live Feed & Replay Barrier', () => {
  let ctx: TestAppContext;

  beforeEach(async () => {
    ctx = await createTestApp();
  });

  afterEach(async () => {
    await ctx.cleanup();
  });

  it('broadcasts live balls to multiple simultaneous clients without duplicates', async () => {
    const c1 = await openWs(`${ctx.wsBaseUrl}?matchId=demo&since=0`);
    const c2 = await openWs(`${ctx.wsBaseUrl}?matchId=demo&since=0`);

    await Promise.all([
      c1.waitFor((m) => m.some((x) => x.type === 'replay_complete')),
      c2.waitFor((m) => m.some((x) => x.type === 'replay_complete')),
    ]);

    for (let i = 0; i < 4; i++) {
      await ctx.instance.simulator.simulateNextBall('demo');
    }

    await Promise.all([
      c1.waitFor((m) => m.filter((x) => x.type === 'ball').length === 4),
      c2.waitFor((m) => m.filter((x) => x.type === 'ball').length === 4),
    ]);

    const seqs1 = c1.messages
      .filter((m): m is Extract<WsServerMessage, { type: 'ball' }> => m.type === 'ball')
      .map((m) => m.seq);
    const seqs2 = c2.messages
      .filter((m): m is Extract<WsServerMessage, { type: 'ball' }> => m.type === 'ball')
      .map((m) => m.seq);

    expect(seqs1).toEqual([1, 2, 3, 4]);
    expect(seqs2).toEqual([1, 2, 3, 4]);

    await Promise.all([c1.close(), c2.close()]);
  });

  it('replays missed balls in ascending order after disconnect with zero duplicates', async () => {
    // Emit initial 2 balls while client is connected
    const client = await openWs(`${ctx.wsBaseUrl}?matchId=demo&since=0`);
    await client.waitFor((m) => m.some((x) => x.type === 'replay_complete'));

    await ctx.instance.simulator.simulateNextBall('demo');
    await ctx.instance.simulator.simulateNextBall('demo');
    await client.waitFor((m) => m.filter((x) => x.type === 'ball').length === 2);

    // Client disconnects after seq 2
    await client.close();

    // 4 deliveries happen while disconnected (seq 3, 4, 5, 6)
    for (let i = 0; i < 4; i++) {
      await ctx.instance.simulator.simulateNextBall('demo');
    }

    // Reconnect with since=2
    const reconnected = await openWs(`${ctx.wsBaseUrl}?matchId=demo&since=2`);
    await reconnected.waitFor((m) => m.some((x) => x.type === 'replay_complete'));

    // Also emit live ball #7 immediately after reconnect
    await ctx.instance.simulator.simulateNextBall('demo');
    await reconnected.waitFor((m) => m.filter((x) => x.type === 'ball').length === 5);

    const ballSeqs = reconnected.messages
      .filter((m): m is Extract<WsServerMessage, { type: 'ball' }> => m.type === 'ball')
      .map((m) => m.seq);

    expect(ballSeqs).toEqual([3, 4, 5, 6, 7]);
    expect(new Set(ballSeqs).size).toBe(5);

    await reconnected.close();
  });
});
