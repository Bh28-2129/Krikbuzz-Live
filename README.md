# Krikbuzz Live

A full-stack, mobile-first real-time cricket match centre featuring an automatic ball-by-ball simulation engine, native RFC 6455 WebSocket streaming with gapless sequence replay, Redis Pub/Sub scaling, transactional over predictions & live leaderboard, rate-limited moderated fan chat, and Groq-powered DB-grounded AI features.

## Tech Stack
- **Frontend**: React 18, Vite, TypeScript, Tailwind CSS, React Router, Axios, Lucide React
- **Backend**: Node.js, Express, TypeScript, Native `ws` WebSocket server, Zod, JWT, bcryptjs
- **Database**: PostgreSQL (NeonDB) with Prisma ORM & SQL migrations
- **Real-time & Rate Limiting**: Redis Pub/Sub + Redis sliding-window rate limiter (`ioredis`), with local in-memory fallback when `REDIS_URL` is unset
- **AI**: Groq API (`GROQ_API_KEY`, configurable `GROQ_MODEL`) with deterministic fallbacks & numeric hallucination guardrails
- **Testing**: Vitest, Supertest, `ws` integration tests

## Repository Structure
```text
├── shared/          # Shared TypeScript DTOs, constants, bucket scoring helpers
├── server/          # Express API, Prisma schema & migrations, simulator, ws server, AI, tests
│   ├── prisma/      # schema.prisma, migrations/, seed.ts
│   ├── src/         # config, middleware, repositories, services, simulator, sockets, ai, routes
│   └── tests/       # Vitest + Supertest + WebSocket integration suites
├── client/          # React + Vite + Tailwind CSS dark sports dashboard
├── docs/            # API.md, ARCHITECTURE.md, DEPLOYMENT.md
├── docker-compose.yml
├── render.yaml
└── .env.example
```

## Quick Start (Local)

### 1. Prerequisites
- Node.js >= 20
- Optional: Docker Desktop (for local PostgreSQL + Redis)

### 2. Install & Configure
```bash
cp .env.example .env
npm install
npm run build:shared
```

### 3. Option A — Full Local Stack with Docker (Postgres + Redis)
```bash
docker compose up -d
# Update DATABASE_URL, DIRECT_URL, and REDIS_URL in .env to match docker-compose.yml
npm run prisma:generate
npm run prisma:deploy
npm run seed
```

### 4. Option B — Zero-Dependency Local Preview
If `DATABASE_URL` and `REDIS_URL` are left empty in `.env`, the backend automatically runs with its contract-faithful `InMemoryRepository`, in-memory EventBus, and deterministic AI fallbacks so you can preview immediately (production **requires** `DATABASE_URL` and a strong `JWT_SECRET`).

### 5. Run Backend & Frontend
```bash
# Terminal 1 (API + WS + automatic demo match simulator every 3s)
npm run dev:server

# Terminal 2 (Vite dev server at http://localhost:5173)
npm run dev:client
```

## Scripts
| Command | Description |
| --- | --- |
| `npm run build` | Build `shared`, `server`, and `client` |
| `npm run typecheck` | Run TypeScript typechecks across all workspaces |
| `npm test` | Build `shared` and run Vitest integration test suite |
| `npm run prisma:generate` | Generate Prisma Client |
| `npm run prisma:deploy` | Apply committed PostgreSQL migrations |
| `npm run seed` | Seed permanent `demo` match and optional env-configured admin |

## Environment Variables
See [`.env.example`](./.env.example) for full documentation of all variables (`DATABASE_URL`, `DIRECT_URL`, `REDIS_URL`, `JWT_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `GROQ_API_KEY`, `GROQ_MODEL`, `SIMULATOR_INTERVAL_MS`, `VITE_API_URL`, `VITE_WS_URL`).

## Documentation
- [API & WebSocket Contract](./docs/API.md)
- [Architecture & Scalability](./docs/ARCHITECTURE.md)
- [Deployment Guide (NeonDB, Redis, Render, Vercel)](./docs/DEPLOYMENT.md)

## Security Rules
- Public signup **always** assigns `role: "fan"`.
- Admin accounts are created only via environment bootstrap (`ADMIN_EMAIL` + `ADMIN_PASSWORD`) or protected DB seeding.
- Secrets are never hardcoded or committed.
- Ask the Match answers are strictly computed from persisted database events; off-topic/unavailable questions are refused.
