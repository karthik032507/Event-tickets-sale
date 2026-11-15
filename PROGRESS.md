# PROGRESS.md

## Done
- Phase 0, Step 0.1: architecture overview and request flow explained
- Decision D1: repo layout = Option A (recorded in DECISIONS.md)

- Decisions D2 (layered folders) and D3 (no test framework; scripts + k6) recorded

- Decision D4: roles = user / organizer / admin
- Step 0.2 folder structure: done (layered, tree approved)

- Decision D5 + Step 0.3 User model approved (single role string)

- Decision D6 + Event model approved (soldSeats counter, 2 indexes)

- Decision D7 + Booking model approved (created only on confirm). Step 0.3 data models complete.

- Decisions D8 (/api/v1) and D9 (delete only if soldSeats = 0). Step 0.4 endpoint list approved (holds are their own resource: /holds)

- Decisions D10 (plain colon keys), D11 (hold = 5 min), D12 (cache TTL = 60 s). Step 0.5 Redis key design done.
  Deferred: rate-limit key shape (Phase 6), how expired holds return seats (Phase 5).

- Step 0.6: README skeleton created. **Phase 0 complete.**

- Phase 1, Step 1.1: D13 (Redis in Docker, Mongo on Atlas) and D14 (nodemon) decided; backend/package.json created

- Phase 1, Step 1.2: D15 + D16 decided; docker-compose.dev.yml created, Redis running (verified PONG)

- Phase 1, Step 1.3: D17 decided; .gitignore, backend/.env.example, backend/.env created (user must paste own MONGO_URI)

- Phase 1, Step 1.4: D18 (dotenv) + D19 (zod) decided; config/env.js written (testing in progress)

- Phase 1, Step 1.5: D20 (pino) + D21 (debug dev / info prod); utils/logger.js written and tested

- Phase 1, Step 1.6: D22 (fail fast); config/db.js written, Atlas connection verified

- Fast mode adopted. D23–D31 decided; redis.js, AppError.js, errorHandler.js, health.routes.js, app.js, server.js written.
  Verified: Redis-down-at-startup fails fast (exit 1); /health 200 -> 503 (Redis stopped) -> 200 (Redis back);
  unknown route 404 NOT_FOUND; bad JSON 400 INVALID_JSON; helmet headers present. **Phase 1 complete.**

- Phase 2: D32–D42 decided. User model, password utils, validate middleware, zod validators, auth + users services/controllers/routes,
  authenticate/authorize middleware, seed:admin script, log redaction. All 20 auth tests pass (register/validation/duplicate,
  login generic error, httpOnly cookie, me 401/200, refresh rotation, reused token rejected, 403 for non-admin, admin promote,
  logout deletes Redis key). **Phase 2 complete.**

- Phase 3: D43–D48 decided (D44 = hybrid ?when filter). Event model + indexes, validators, events service/controller/routes,
  query validation, seed:events demo script. All 26 events tests pass (list filters/pagination/limits, 401/403 on create,
  validation incl. float price and sale-after-event, sneaky soldSeats/createdBy ignored, INVALID_ID / 404, mine per organizer,
  ownership 403, atomic totalSeats >= soldSeats guard 409, delete blocked with sales 409, delete unsold 204). **Phase 3 complete.**

- Phase 4: D49–D55 decided. Mongo moved to a local container (named volume, ports bound to 127.0.0.1), cache-aside for
  event list + detail (utils/cache.js: fail open, SCAN invalidation, X-Cache header, CACHE_ENABLED flag), seed scripts clear
  the cache, seedBench.js (1000 events in flashsale_bench), k6 script + runner. All 21 cache checks pass (MISS->HIT, per-page
  keys, TTL 60, 404 not cached, edit/create/delete invalidate, Redis down -> 200 BYPASS + health 503, recovery).
  Benchmark (inside Docker, median of 3): 372 -> 2,211 req/s (5.9x), p95 181 -> 35 ms (80% lower), 0 errors.
  First attempt through Docker Desktop port forwarding discarded (13-18 ms per round trip). **Phase 4 complete.**

- Phase 5: D56–D66 decided. Git repository started (baseline commit for Phases 0-4). Local Mongo converted to a one-member
  replica set (transactions), Redis snapshots disabled. Booking model (unique (user, idempotencyKey) and holdId), Lua scripts
  (createHold / claimHold / restoreHold / endHold / addSeats) behind src/redis/holdStore.js (fail closed: 503), holds and
  bookings services/controllers/routes, hold sweeper every 5 s, mock payment, live seatsLeft via MGET, totalSeats rules during
  a sale, event delete clears the counter, single-flight on cache misses. All 66 booking checks pass (validation, sale window,
  HOLD_EXISTS / NOT_ENOUGH_SEATS / SOLD_OUT, cancel, pay + idempotent replay + key reuse 422, decline 402 restores the hold,
  booking lists + 403s, expiry + sweeper, stuck payments both ways, Mongo final guard 409, counter rebuild, totalSeats rules,
  EVENT_HAS_HOLDS, Redis down -> 503 while reads BYPASS, rebuild after a Redis restart). Oversell test (500 users, 100 seats,
  double pays): 0 oversold, 0 double bookings in 3 of 3 runs. Phase 3 events tests re-run: pass (expected change: lowering
  seats during a live sale is now SALE_IN_PROGRESS). **Phase 5 complete.**

- Phase 6: D67–D73 decided. Sliding-window-log limiter (src/redis/lua/rateLimit.lua + src/middleware/rateLimit.js), keys
  rl:{name}:{client}, applied to login (per IP + per email), register, holds, pay (per user) and public event reads;
  429 + Retry-After + RateLimit-* headers; fail open; TRUST_PROXY and RATE_LIMIT_ENABLED flags. All 17 checks pass
  (headers, 6th attempt 429, per-IP vs per-email, sliding window ageing, per-user holds 10/min, X-Forwarded-For ignored
  without trust proxy, Redis down -> allowed, 50 parallel logins -> exactly 5 pass). Overhead measured with the k6 runner
  (third mode): see BENCHMARKS.md. **Phase 6 complete.**

- Phase 7: D74–D80 decided. BullMQ queue `emails` (src/queues/emailQueue.js), job queued after the booking commits,
  jobId = bookingId; separate worker process (src/worker.js, npm run worker) with Nodemailer (Ethereal in dev, SMTP via env),
  5 attempts with exponential backoff, booking.confirmationSentAt for duplicate-proof sends, npm run email:requeue repair
  script. All 18 checks pass (pay 201 in ~0.4 s without waiting for SMTP, preview link, replay and re-add queue nothing,
  re-queued sent booking skipped, worker down -> job waits -> sent on restart, SMTP down -> backoff 2 s/4 s -> recovers on
  attempt 4, missing booking fails once with no retries, requeue finds and sends a lost one). Phase 5 suites re-run: 66/66
  and oversell 0 oversold. **Phase 7 complete.**

- Phase 8: D81–D90 (user delegated the remaining decisions: "from here ur wish complete the entire project").
  React 19 + Vite 8 + Tailwind 4 + TanStack Query + React Router 7 in frontend/: events (tabs, pages, live seats),
  event detail (polls every 5 s), login/register, checkout (server-anchored countdown, idempotency key per attempt,
  decline demo), my bookings (email sent badge), organizer dashboard/form/bookings. Build passes; browser walkthrough
  (frontend/scripts/walkthrough.mjs, real Edge): 12 of 12 flows pass, screenshots in docs/screenshots/. **Phase 8 complete.**

- Phase 9: D91–D96. backend/Dockerfile + frontend/Dockerfile (multi-stage; web image 93 MB vs 411 MB build stage),
  docker-compose.yml (mongo replica set, redis AOF, api1, worker, web = Nginx + SPA, only :8080 published, healthchecks,
  restart policies, init, secrets from root .env), X-Served-By + instance log field. Verified: 12/12 browser flows via
  Nginx, AOF survives a Redis restart, kill -9 -> auto-restart, docker stop -> graceful shutdown. **Phase 9 complete.**

- Phase 10: D97–D101. api1/api2/api3 behind Nginx (round robin, keepalive, passive health checks, resolve, retries only
  for safe requests), TRUST_PROXY. Verified 10/10/10 distribution; oversell test inside Docker across 3 instances:
  0 oversold, 0 double bookings in 3 of 3 runs (500 holds answered in ~0.75 s). Found + fixed a keep-alive race
  (Node 5 s < Nginx idle -> 1 POST in 500 got 502): Node keepAliveTimeout 65 s > Nginx 30 s. **Phase 10 complete.**

- Phase 11: D102–D104. benchmarks/run-scale-bench.ps1 on the production stack: 1 -> 3 instances 1,446 -> 2,211 req/s
  (1.53x), p95 97 -> 68 ms; failover (api2 stopped mid-load) 65,454 requests, 0 failed. CPU shows the laptop is the
  ceiling (every API ~100%, Nginx 123%). Final README: results, screenshots, architecture, booking flow, API table,
  decisions, limitations. **Phase 11 complete.**

- Phase 12: resume bullets (measured only), 60-second pitch, system-design outline, four debugging stories and next steps,
  added to the personal revision notes PDF (git-ignored). **Phase 12 complete. Project complete.**

## Current step
- Done. Optional: push to GitHub (create an empty repo, then `git remote add origin <url>` and `git push -u origin main`).
- Phase 9: Redis AOF everysec (D64), replica-set init in the production Compose file

## Phases
- [x] Phase 0 Planning
- [x] Phase 1 Backend foundation
- [x] Phase 2 Auth and RBAC
- [x] Phase 3 Events module
- [x] Phase 4 Redis caching
- [x] Phase 5 Booking engine
- [x] Phase 6 Rate limiting
- [x] Phase 7 Queue and worker
- [x] Phase 8 Frontend
- [x] Phase 9 Dockerize
- [x] Phase 10 Nginx and scaling
- [x] Phase 11 Final benchmarks and polish
- [x] Phase 12 Resume and interview pack
