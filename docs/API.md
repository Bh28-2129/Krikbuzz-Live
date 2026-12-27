# Krikbuzz Live — REST & WebSocket API Reference

Base URL (local): `http://localhost:4000`
WebSocket URL (local): `ws://localhost:4000/ws`

All authenticated routes expect:
```http
Authorization: Bearer <JWT_TOKEN>
```

---

## Health

### `GET /api/health`
Response `200`:
```json
{ "status": "ok" }
```

---

## Authentication

### `POST /api/auth/signup`
Always creates a `fan` account (any client-supplied `role` field is stripped/ignored).

Request:
```json
{ "email": "fan@example.com", "password": "SecurePass123", "name": "Fan" }
```
Response `201`:
```json
{
  "token": "JWT_TOKEN",
  "user": { "id": "USER_ID", "email": "fan@example.com", "name": "Fan", "role": "fan" }
}
```
Errors: `400` validation error, `409` duplicate email.

### `POST /api/auth/login`
Request:
```json
{ "email": "fan@example.com", "password": "SecurePass123" }
```
Response `200`:
```json
{
  "token": "JWT_TOKEN",
  "user": { "id": "USER_ID", "email": "fan@example.com", "name": "Fan", "role": "fan" }
}
```
Errors: `400` validation error, `401` invalid credentials.

### `GET /api/auth/me` *(Auth required)*
Returns `{ "user": { id, email, name, role } }`.

---

## Matches & Live Feed

### `GET /api/matches`
Returns `{ "matches": MatchSummaryDTO[] }`.

### `GET /api/matches/:id`
Returns `{ "match": MatchSummaryDTO }`.

### `GET /api/matches/:id/balls?since=SEQUENCE_NUMBER`
Returns every persisted delivery where `seq > since`, ordered strictly ascending.
```json
{ "balls": [ { "seq": 1, "innings": 1, "over": 1, "ball": 1, ... } ] }
```
Errors: `400` invalid `since`, `404` unknown match.

---

## Native WebSocket Endpoint

### `GET /ws?matchId=demo&since=SEQUENCE_NUMBER`
RFC 6455 native WebSocket (`ws`).

Connection handshake guarantees gapless replay:
1. Subscribes the socket to live events (Redis Pub/Sub channel `krikbuzz:match:<id>`).
2. Buffers incoming live events while reading persisted history from DB.
3. Replays all persisted balls where `seq > since` in ascending order.
4. Drains buffered live events, dropping duplicates (`seq <= highestBallSeq`).
5. Streams live events and emits `replay_complete`.

Server message types:
- Ball event:
  ```json
  { "type": "ball", "seq": 1, "ball": { ... }, "match": { ... } }
  ```
- Async commentary update:
  ```json
  { "type": "commentary", "seq": 1, "matchId": "demo", "commentary": "...", "commentarySource": "ai" }
  ```
- Chat broadcast:
  ```json
  { "type": "chat", "matchId": "demo", "message": { ... } }
  ```
- Leaderboard refresh:
  ```json
  { "type": "leaderboard", "matchId": "demo", "entries": [ ... ] }
  ```
- Replay marker:
  ```json
  { "type": "replay_complete", "matchId": "demo", "lastSeq": 12, "replayedCount": 10 }
  ```
- Match status change:
  ```json
  { "type": "match_status", "matchId": "demo", "status": "completed", "match": { ... } }
  ```

Client heartbeat: send `{"type":"ping"}`, server replies `{"type":"pong","ts":...}`.

---

## Predictions & Leaderboard

### `POST /api/matches/:id/predictions` *(Auth required)*
Request:
```json
{ "innings": 1, "over": 2, "bucket": "0-5" }
```
Allowed buckets: `"0-5"`, `"6-10"`, `"11+"`.
Rules:
- One prediction per fan per `(matchId, innings, over)`.
- Locked atomically with the simulator using `SELECT ... FOR UPDATE` when the over starts.
- Scoring: `10` exact, `3` adjacent bucket, `0` otherwise.
- Scored idempotently when the over completes.

Errors: `401` unauthenticated, `409` duplicate or over already started.

### `GET /api/matches/:id/predictions` *(Auth required)*
Returns the authenticated fan's predictions for the match.

### `GET /api/matches/:id/leaderboard`
Returns ranked leaderboard entries sorted by `totalPoints DESC, exactHits DESC, adjacentHits DESC`.

---

## Fan Chat

### `GET /api/matches/:id/chat`
Returns the latest 100 approved chat messages in chronological order.

### `POST /api/matches/:id/chat` *(Auth required)*
Request:
```json
{ "text": "Great shot!" }
```
- Sliding-window rate limit: **5 messages per user per 10 seconds** (`429`).
- Moderated via Groq AI + deterministic safety fallback (`422` on abusive content; never persisted or broadcast).
- Broadcast over WebSocket room on success.

---

## Ask the Match (DB-Grounded AI)

### `POST /api/matches/:id/ask`
Request:
```json
{ "question": "Who is the top scorer?" }
```
Response `200`:
```json
{
  "answer": "Aarav Sharma (Mumbai Strikers) is the top scorer with 34 runs off 19 balls.",
  "grounded": true,
  "source": "groq",
  "facts": { "topScorer": "Aarav Sharma", "runs": 34, "balls": 19, "team": "Mumbai Strikers" }
}
```
Off-topic or unavailable questions return `grounded: false` and `source: "refusal"`.
All numeric tokens returned by Groq are verified against the computed DB facts; hallucinations fall back to the deterministic answer.

---

## Admin Simulator Controls *(Admin role required)*

### `POST /api/matches/:id/simulate`
Advances the match by one simulated delivery. Returns `403` for non-admin users.

### `POST /api/matches/:id/reset`
Resets the match back to `seq=0`, innings 1, status `live`.
