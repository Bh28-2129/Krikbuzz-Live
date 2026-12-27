# Krikbuzz Live — Architecture & Scalability Notes

## High-Level Flow

```text
React/Vite Client (Vercel)
   │  HTTPS REST (/api/*)            Native WSS (/ws?matchId=demo&since=N)
   ▼                                 ▼
Stateless Express + ws Nodes (Render)
   ├── Transactional Repositories (Prisma → PostgreSQL / NeonDB)
   ├── Redis Pub/Sub (krikbuzz:match:<id>) — fan-out across backend instances
   ├── Redis Sliding-Window Rate Limiter (5 chat msgs / 10s / user)
   ├── Cricket Simulation Engine (SELECT ... FOR UPDATE serialization)
   └── Groq AI Services (non-blocking commentary, grounded Ask the Match, chat moderation)
```

## Consistency & Concurrency Guarantees
1. **Strictly monotonic ball sequence (`seq`)**: Unique index `(matchId, seq)` plus row-level `SELECT id FROM matches WHERE id = $1 FOR UPDATE` inside `prisma.$transaction`. Restarts resume cleanly from `lastSeq`.
2. **Prediction vs. Over-Start race**: `createPredictionAtomic` acquires the exact same `FOR UPDATE` match row lock before checking whether any ball exists in `(innings, over)`. Either the prediction commits before ball 1 or it is cleanly rejected with HTTP `409`.
3. **Idempotent scoring**: Prediction scoring uses `updateMany({ where: { id, isScored: false } })` inside the over-completion transaction so predictions can never be double-scored.
4. **Gapless WebSocket replay**: The socket subscribes to the live event bus *before* querying the database, queues concurrent live messages during history replay, deduplicates by `seq`, and then opens the barrier for real-time delivery.

## Scaling Strategy Toward 100k Concurrent Fans
- **Horizontal WebSocket tier**: Multiple stateless Node instances sit behind a load balancer supporting sticky/upgraded WS connections; Redis Pub/Sub distributes every ball event once per instance rather than per fan.
- **Zero per-fan DB queries on live broadcasts**: Score summaries are computed once per delivery and embedded in the broadcast message.
- **Backpressure protection**: `perMessageDeflate: false` reduces per-socket CPU overhead; slow consumers exceeding `1 MB` `bufferedAmount` are disconnected (`1013`) so they cannot stall healthy fans.
- **Heartbeat & cleanup**: 25s ping/pong sweep terminates dead sockets and unsubscribes them from Redis channels.
- **Indexes & pagination**: Composite indexes cover `(match_id, seq)`, `(match_id, innings, over)`, `(match_id, innings, over, is_scored)`, and `(match_id, created_at)`.

> Note: The architecture is designed for horizontal scaling, but actual 100k concurrent fan capacity must be validated via distributed load testing (e.g. k6 / Artillery) on production-sized infrastructure.
