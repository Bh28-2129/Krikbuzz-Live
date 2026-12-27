import type { AddressInfo } from 'node:net';
import WebSocket from 'ws';
import type { WsServerMessage } from '@krikbuzz/shared';
import { createAppInstance } from '../src/app.js';
import { loadConfig } from '../src/config/env.js';
import { InMemoryRepository } from '../src/repositories/in-memory-repository.js';

interface ClientTracker {
  id: number;
  ws: WebSocket;
  receivedSeqs: number[];
  latenciesMs: number[];
  duplicates: number;
  outOfOrder: number;
  replayComplete: boolean;
}

const TOTAL_CLIENTS = 50;
const INITIAL_BALLS = 8;
const GAP_BALLS = 6; // emitted while 10 clients are disconnected
const LIVE_TRANSITION_BALLS = 6; // emitted concurrently with reconnects
const TOTAL_EXPECTED_BALLS = INITIAL_BALLS + GAP_BALLS + LIVE_TRANSITION_BALLS;
const DISCONNECT_COUNT = 10;

function connectClient(
  id: number,
  wsUrl: string,
  sentAt: Map<number, number>,
): Promise<ClientTracker> {
  return new Promise((resolve, reject) => {
    const tracker: ClientTracker = {
      id,
      ws: new WebSocket(wsUrl),
      receivedSeqs: [],
      latenciesMs: [],
      duplicates: 0,
      outOfOrder: 0,
      replayComplete: false,
    };

    const seen = new Set<number>();
    let lastSeq = -1;

    tracker.ws.on('message', (data) => {
      const msg = JSON.parse(data.toString()) as WsServerMessage;
      if (msg.type === 'replay_complete') {
        tracker.replayComplete = true;
      } else if (msg.type === 'ball') {
        const now = performance.now();
        if (seen.has(msg.seq)) {
          tracker.duplicates += 1;
        }
        if (msg.seq <= lastSeq) {
          tracker.outOfOrder += 1;
        }
        seen.add(msg.seq);
        lastSeq = Math.max(lastSeq, msg.seq);
        tracker.receivedSeqs.push(msg.seq);
        const start = sentAt.get(msg.seq);
        if (start !== undefined) {
          tracker.latenciesMs.push(now - start);
        }
      }
    });

    tracker.ws.once('open', () => resolve(tracker));
    tracker.ws.once('error', reject);
  });
}

async function waitForAll(
  condition: () => boolean,
  timeoutMs = 10000,
  label = 'condition',
): Promise<void> {
  const start = Date.now();
  while (!condition()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error(`Timed out waiting for ${label} after ${timeoutMs}ms`);
    }
    await new Promise((r) => setTimeout(r, 20));
  }
}

async function main() {
  const config = loadConfig({
    NODE_ENV: 'test',
    PORT: '0',
    JWT_SECRET: 'load-test-secret-that-is-over-32-characters-long',
    SIMULATOR_ENABLED: 'false',
    DEMO_MATCH_OVERS: '20',
    REDIS_URL: '',
  });
  const repo = new InMemoryRepository();
  const instance = await createAppInstance({ config, repo });

  await new Promise<void>((resolve) => instance.server.listen(0, '127.0.0.1', resolve));
  const addr = instance.server.address() as AddressInfo;
  const wsBase = `ws://127.0.0.1:${addr.port}/ws`;

  const sentAt = new Map<number, number>();
  const clients: ClientTracker[] = [];
  const reconnectedClients: ClientTracker[] = [];

  try {
    // 1. Connect 50 independent WebSocket clients
    const connectPromises = Array.from({ length: TOTAL_CLIENTS }, (_, i) =>
      connectClient(i + 1, `${wsBase}?matchId=demo&since=0`, sentAt),
    );
    clients.push(...(await Promise.all(connectPromises)));
    await waitForAll(
      () => clients.every((c) => c.replayComplete),
      8000,
      'initial replay_complete on 50 clients',
    );

    // 2. Emit INITIAL_BALLS and record send timestamp
    for (let i = 0; i < INITIAL_BALLS; i++) {
      const seq = i + 1;
      sentAt.set(seq, performance.now());
      await instance.simulator.simulateNextBall('demo');
      await new Promise((r) => setTimeout(r, 35));
    }

    await waitForAll(
      () => clients.every((c) => c.receivedSeqs.length === INITIAL_BALLS),
      8000,
      'initial balls on 50 clients',
    );

    const liveLatencies = clients.flatMap((c) => c.latenciesMs);
    const sortedLat = liveLatencies.slice().sort((a, b) => a - b);
    const p95 = sortedLat[Math.floor(sortedLat.length * 0.95)] ?? 0;
    const maxLat = sortedLat[sortedLat.length - 1] ?? 0;
    const avgLat =
      sortedLat.reduce((a, b) => a + b, 0) / Math.max(1, sortedLat.length);

    // 3. Disconnect 10 clients after seq = INITIAL_BALLS
    const disconnected = clients.slice(0, DISCONNECT_COUNT);
    const stayConnected = clients.slice(DISCONNECT_COUNT);
    await Promise.all(
      disconnected.map(
        (c) =>
          new Promise<void>((res) => {
            c.ws.once('close', () => res());
            c.ws.close();
          }),
      ),
    );

    // 4. Emit GAP_BALLS while 10 clients are offline
    for (let i = 0; i < GAP_BALLS; i++) {
      const seq = INITIAL_BALLS + i + 1;
      sentAt.set(seq, performance.now());
      await instance.simulator.simulateNextBall('demo');
      await new Promise((r) => setTimeout(r, 25));
    }

    // 5. Reconnect those 10 clients with since=INITIAL_BALLS WHILE simultaneously emitting LIVE_TRANSITION_BALLS
    const reconnectTask = Promise.all(
      disconnected.map((c) =>
        connectClient(c.id, `${wsBase}?matchId=demo&since=${INITIAL_BALLS}`, sentAt),
      ),
    );
    const emitDuringReconnectTask = (async () => {
      for (let i = 0; i < LIVE_TRANSITION_BALLS; i++) {
        const seq = INITIAL_BALLS + GAP_BALLS + i + 1;
        sentAt.set(seq, performance.now());
        await instance.simulator.simulateNextBall('demo');
        await new Promise((r) => setTimeout(r, 15));
      }
    })();

    const [reconnected] = await Promise.all([reconnectTask, emitDuringReconnectTask]);
    reconnectedClients.push(...reconnected);

    await waitForAll(
      () =>
        stayConnected.every((c) => c.receivedSeqs.length === TOTAL_EXPECTED_BALLS) &&
        reconnectedClients.every(
          (c) =>
            c.replayComplete &&
            c.receivedSeqs.length === GAP_BALLS + LIVE_TRANSITION_BALLS,
        ),
      10000,
      'all 50 clients receiving every ball after replay-to-live transition',
    );

    // 6. Validate strict sequence integrity across ALL 50 clients
    const expectedAll = Array.from({ length: TOTAL_EXPECTED_BALLS }, (_, i) => i + 1);
    const expectedReplayedAndLive = Array.from(
      { length: GAP_BALLS + LIVE_TRANSITION_BALLS },
      (_, i) => INITIAL_BALLS + i + 1,
    );

    let totalDuplicates = 0;
    let totalOutOfOrder = 0;
    let mismatches = 0;

    for (const c of stayConnected) {
      totalDuplicates += c.duplicates;
      totalOutOfOrder += c.outOfOrder;
      if (JSON.stringify(c.receivedSeqs) !== JSON.stringify(expectedAll)) {
        mismatches += 1;
        console.error(`Stay-connected client #${c.id} mismatch:`, c.receivedSeqs);
      }
    }

    for (const c of reconnectedClients) {
      totalDuplicates += c.duplicates;
      totalOutOfOrder += c.outOfOrder;
      if (
        JSON.stringify(c.receivedSeqs) !== JSON.stringify(expectedReplayedAndLive)
      ) {
        mismatches += 1;
        console.error(`Reconnected client #${c.id} mismatch:`, c.receivedSeqs);
      }
    }

    const report = {
      clientsTotal: TOTAL_CLIENTS,
      clientsReconnectedMidStream: DISCONNECT_COUNT,
      ballsExpectedTotal: TOTAL_EXPECTED_BALLS,
      ballsMissedDuringDisconnect: GAP_BALLS,
      ballsEmittedDuringReconnectBarrier: LIVE_TRANSITION_BALLS,
      totalDuplicates,
      totalOutOfOrder,
      sequenceMismatches: mismatches,
      liveDeliveryLatencyMs: {
        samples: liveLatencies.length,
        min: Number((sortedLat[0] ?? 0).toFixed(2)),
        avg: Number(avgLat.toFixed(2)),
        p95: Number(p95.toFixed(2)),
        max: Number(maxLat.toFixed(2)),
        under1000ms: maxLat < 1000,
      },
      passed:
        totalDuplicates === 0 &&
        totalOutOfOrder === 0 &&
        mismatches === 0 &&
        maxLat < 1000,
    };

    console.log(JSON.stringify(report, null, 2));

    if (!report.passed) {
      process.exitCode = 1;
    }
  } finally {
    for (const c of [...clients, ...reconnectedClients]) {
      try {
        c.ws.close();
      } catch {
        // ignore
      }
    }
    await instance.close();
  }
}

main().catch((err) => {
  console.error('WS load test failed:', err);
  process.exit(1);
});
