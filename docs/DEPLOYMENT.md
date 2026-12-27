# Krikbuzz Live — Deployment Guide

## 1. Database (NeonDB PostgreSQL)
1. Create a free project on [NeonDB](https://neon.tech).
2. Copy the **pooled** connection string → `DATABASE_URL` (append `?sslmode=require`).
3. Copy the **direct (unpooled)** connection string → `DIRECT_URL` (used by Prisma migrations).
4. Apply the initial migration from your terminal:
   ```bash
   cd server
   DATABASE_URL="..." DIRECT_URL="..." npx prisma migrate deploy
   DATABASE_URL="..." DIRECT_URL="..." npm run seed
   ```

## 2. Redis (Upstash / Render Redis / Redis Cloud)
1. Provision a managed Redis instance with TLS (`rediss://...`).
2. Copy the connection URL → `REDIS_URL`.

## 3. Groq API
1. Create an API key at [console.groq.com](https://console.groq.com).
2. Set `GROQ_API_KEY` and optionally `GROQ_MODEL` (default: `openai/gpt-oss-120b`).

## 4. Backend (Render)
1. Push this repository to a **public GitHub repository**.
2. On [Render](https://render.com), click **New → Blueprint** and select this repo (uses `render.yaml`), **or** create a Web Service manually:
   - Build Command:
     `npm install && npm run build:shared && npm run prisma:generate --workspace=@krikbuzz/server && npm run build:server`
   - Start Command:
     `npm run prisma:deploy --workspace=@krikbuzz/server && npm run start --workspace=@krikbuzz/server`
   - Health Check Path: `/api/health`
3. Configure environment variables:
   - `DATABASE_URL`, `DIRECT_URL`, `REDIS_URL`
   - `JWT_SECRET` (32+ random chars)
   - `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME`
   - `GROQ_API_KEY`, `GROQ_MODEL`
   - `CORS_ORIGIN` (set to your Vercel frontend URL, e.g. `https://krikbuzz-live.vercel.app`)
   - `SIMULATOR_ENABLED=true`, `SIMULATOR_INTERVAL_MS=3000`, `DEMO_MATCH_ID=demo`

## 5. Frontend (Vercel)
1. On [Vercel](https://vercel.com), import the same GitHub repository.
2. Set **Root Directory** to `client`.
3. Add environment variables:
   - `VITE_API_URL` = `https://<your-render-service>.onrender.com`
   - `VITE_WS_URL` = `wss://<your-render-service>.onrender.com/ws`
4. Notice `client/vercel.json` handles SPA client-side routing rewrites.
5. Note: If Vercel installs from the monorepo root, set Install Command to `npm install --prefix ..` and Build Command to `npm run build:shared --prefix .. && npm run build`.

## 6. Post-Deploy Verification Checklist
- `GET https://<api>/api/health` → `{"status":"ok"}`
- `GET https://<api>/api/matches/demo/balls?since=0` returns incrementing deliveries
- Connect with `wscat -c "wss://<api>/ws?matchId=demo&since=0"` and verify live `{"type":"ball","seq":...}` stream
- Sign up on frontend, submit an over prediction, send a chat message, test moderation rejection, ask a DB-grounded question
- Log in with `ADMIN_EMAIL` and verify `/admin` controls work
