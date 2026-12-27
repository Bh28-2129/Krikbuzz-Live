import { Redis } from 'ioredis';
import type { WsServerMessage } from '@krikbuzz/shared';
import { logger } from '../utils/logger.js';

export type ChannelMessage = {
  matchId: string;
  payload: WsServerMessage;
};

export type MessageHandler = (msg: ChannelMessage) => void;

export interface EventBus {
  readonly mode: 'redis' | 'memory';
  publish(matchId: string, payload: WsServerMessage): Promise<void>;
  subscribe(matchId: string, handler: MessageHandler): () => void;
  close(): Promise<void>;
}

const channelName = (matchId: string) => `krikbuzz:match:${matchId}`;

export class InMemoryEventBus implements EventBus {
  public readonly mode = 'memory' as const;
  private listeners = new Map<string, Set<MessageHandler>>();

  async publish(matchId: string, payload: WsServerMessage): Promise<void> {
    const handlers = this.listeners.get(matchId);
    if (!handlers || handlers.size === 0) return;
    const msg: ChannelMessage = { matchId, payload };
    for (const h of handlers) {
      try {
        h(msg);
      } catch (err) {
        logger.error('InMemoryEventBus handler error', {
          matchId,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }
  }

  subscribe(matchId: string, handler: MessageHandler): () => void {
    let set = this.listeners.get(matchId);
    if (!set) {
      set = new Set();
      this.listeners.set(matchId, set);
    }
    set.add(handler);
    return () => {
      const current = this.listeners.get(matchId);
      if (!current) return;
      current.delete(handler);
      if (current.size === 0) {
        this.listeners.delete(matchId);
      }
    };
  }

  async close(): Promise<void> {
    this.listeners.clear();
  }
}

export class RedisEventBus implements EventBus {
  public readonly mode = 'redis' as const;
  private pub: Redis;
  private sub: Redis;
  private handlers = new Map<string, Set<MessageHandler>>();
  private subscribedChannels = new Set<string>();

  constructor(redisUrl: string) {
    this.pub = new Redis(redisUrl, {
      maxRetriesPerRequest: 3,
      enableReadyCheck: true,
      lazyConnect: false,
    });
    this.sub = new Redis(redisUrl, {
      maxRetriesPerRequest: 3,
      enableReadyCheck: true,
      lazyConnect: false,
    });

    this.pub.on('error', (err) => {
      logger.error('Redis publisher error', { error: err.message });
    });
    this.sub.on('error', (err) => {
      logger.error('Redis subscriber error', { error: err.message });
    });

    this.sub.on('message', (channel, raw) => {
      const matchId = channel.replace(/^krikbuzz:match:/, '');
      const set = this.handlers.get(matchId);
      if (!set || set.size === 0) return;
      try {
        const payload = JSON.parse(raw) as WsServerMessage;
        const msg: ChannelMessage = { matchId, payload };
        for (const h of set) {
          h(msg);
        }
      } catch (err) {
        logger.error('Failed to parse Redis pub/sub message', {
          channel,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    });
  }

  async publish(matchId: string, payload: WsServerMessage): Promise<void> {
    await this.pub.publish(channelName(matchId), JSON.stringify(payload));
  }

  subscribe(matchId: string, handler: MessageHandler): () => void {
    let set = this.handlers.get(matchId);
    if (!set) {
      set = new Set();
      this.handlers.set(matchId, set);
    }
    set.add(handler);

    const ch = channelName(matchId);
    if (!this.subscribedChannels.has(ch)) {
      this.subscribedChannels.add(ch);
      this.sub.subscribe(ch).catch((err) => {
        logger.error('Redis subscribe failed', { channel: ch, error: err.message });
      });
    }

    return () => {
      const current = this.handlers.get(matchId);
      if (!current) return;
      current.delete(handler);
      if (current.size === 0) {
        this.handlers.delete(matchId);
        this.subscribedChannels.delete(ch);
        this.sub.unsubscribe(ch).catch(() => {});
      }
    };
  }

  async close(): Promise<void> {
    this.handlers.clear();
    await Promise.allSettled([this.pub.quit(), this.sub.quit()]);
  }
}

export function createEventBus(redisUrl?: string): EventBus {
  if (redisUrl && redisUrl.trim()) {
    logger.info('Using Redis Pub/Sub event bus');
    return new RedisEventBus(redisUrl.trim());
  }
  logger.info('REDIS_URL not set; using in-memory single-instance event bus');
  return new InMemoryEventBus();
}
