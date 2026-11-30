# Flash-Sale Ticket Booking System

A full-stack ticket booking platform built for **flash sales**: thousands of people try to buy a few hundred seats at the same moment. It stays fast, **never oversells**, never double-charges, and protects itself from abuse. Every number below was measured; how is in [BENCHMARKS.md](BENCHMARKS.md), and every design choice with its alternatives is in [DECISIONS.md](DECISIONS.md).

![Home page](docs/screenshots/01-home.png)

## Results (measured)

| What | Result |
|---|---|
| **No overselling** under a real race | 500 users for 100 seats, every winner paying twice at once: **100 holds, 100 bookings, 0 oversold, 0 double bookings**, across 3 API instances (3 of 3 runs). The naive read-then-write version oversold by **400** in the same test |
| Redis cache-aside on event reads | **5.9x throughput** (372 -> 2,211 req/s), **p95 181 -> 35 ms** |
| Horizontal scaling behind Nginx | 1 -> 3 instances: **1.5x throughput** (1,446 -> 2,211 req/s), **p95 97 -> 68 ms**, on one laptop |
| Failover | api2 stopped mid-load: **0 failed requests out of 65,454** |
| Rate limiting | 50 parallel logins: **exactly 5 pass, 45 get 429**; cost at full load measured (2,212 -> 1,493 req/s) |
| Flash-sale speed | 500 concurrent hold requests answered in **~0.75 s** by 3 instances, using **~10 MongoDB queries** in total |

## Features
- **Discover**: trending hero, search, category filters (music, comedy, sports, festivals, theatre), live availability ("Selling fast", "Only 12 left", "Coming soon" with a countdown)
- **Book now** with a ticket stepper (max 4); tickets are reserved for 5 minutes while you pay, with a server-anchored timer
- **Checkout** with card / UPI (simulated, Stripe-style test cards: `4242…` pays, `4000 0000 0000 0002` is declined); retries and double taps never create a second booking
- **E-ticket** with a QR code and "Add to calendar"; **My tickets** with upcoming / past; confirmation email sent by a background worker
- **Organizer dashboard**: revenue, tickets sold, live reservations, attendees, event form with live poster preview
- JWT access token + rotating refresh token (httpOnly cookie); roles: user, organizer, admin; per-user / per-IP rate limits
- Every event gets generated poster art (category colours + a motif seeded by the event id), fully responsive with a sticky mobile booking bar

| Event | Checkout | E-ticket |
|---|---|---|
| ![Event](docs/screenshots/04-event.png) | ![Checkout](docs/screenshots/05-checkout.png) | ![Ticket](docs/screenshots/07-ticket.png) |

| My tickets | Organizer | Mobile |
|---|---|---|
| ![My tickets](docs/screenshots/08-my-tickets.png) | ![Organizer](docs/screenshots/14-organizer.png) | ![Mobile](docs/screenshots/13-mobile.png) |

## Architecture

```
                         Browser (React + TanStack Query)
                                      |
                                      v
                     +------------------------------------+
                     |  Nginx :8080                       |  static React app (hashed assets cached 1 year)
                     |  reverse proxy + load balancer     |  /api -> round robin, passive health checks
                     +------------------------------------+
                          |             |             |
                          v             v             v
                     +---------+   +---------+   +---------+
                     |  api1   |   |  api2   |   |  api3   |   Express 5, stateless; each also runs
                     +---------+   +---------+   +---------+   the hold sweeper (exactly-once via Lua)
                          |  \          |          /  |
                          |   +---------+---------+   |
                          v             v             v
                 +-----------------+         +-------------------------+
                 | MongoDB 7       |         | Redis 7 (AOF)           |
                 | (replica set)   |         | seat counters, holds,   |
                 | users, events,  |         | event cache, sessions,  |
                 | bookings: TRUTH |         | rate limits, job queue  |
                 +-----------------+         +-------------------------+
                          ^                              |
                          |        +----------------+    |  BullMQ jobs
                          +--------| email worker   |<---+
                                   | (Nodemailer)   |
                                   +----------------+
```

**A booking, step by step**
1. `POST /holds` runs one **Lua script** in Redis: no active hold? enough seats? then decrement the counter and store the hold, all as one atomic step. Two buyers can't both get the last seat, even on different API instances.
2. The hold sits in a sorted set by expiry time. Every instance sweeps it every 5 s; unpaid seats go back exactly once.
3. `POST /holds/:id/pay` with an `Idempotency-Key`: claim the hold in Redis (the sweeper can no longer release it) -> mock charge -> **one MongoDB transaction** (insert the booking + increment `soldSeats` only if it still fits) -> delete the hold.
4. After the commit, a job goes to the queue; the worker sends the confirmation email. The user never waits for SMTP.

## Tech stack
| Area | Choice |
|---|---|
| Backend | Node.js 24, Express 5 (ES modules), Mongoose 9, zod, pino |
| Data | MongoDB 7 (one-member replica set for transactions), Redis 7 |
| Queue | BullMQ + a separate worker process, Nodemailer (Ethereal in dev) |
| Frontend | React 19, Vite 8, Tailwind CSS 4, TanStack Query 5, React Router 7 |
| Infra | Docker (multi-stage images), Docker Compose, Nginx 1.29 |
| Testing / load | k6 (inside Docker), Node scripts for concurrency proofs, playwright-core walkthrough in Edge |

## Getting started

### Run everything in Docker
```bash
cp .env.example .env                 # fill in the two JWT secrets and an admin password
docker compose up -d --build         # MongoDB, Redis, 3 APIs, email worker, Nginx + frontend
docker compose run --rm api1 node src/scripts/seedAdmin.js
docker compose run --rm api1 node src/scripts/seedEvents.js
# open http://localhost:8080   (email previews: docker compose logs worker)
```

### Free hosting (Vercel + Render + MongoDB Atlas)
Step by step in [DEPLOY.md](DEPLOY.md). Same code; the API runs the email worker in-process (`RUN_WORKER_IN_API=true`) and reads Redis from `REDIS_URL`.

### Development setup (hot reload)
```bash
docker compose -f docker-compose.dev.yml up -d   # Redis + MongoDB only, bound to 127.0.0.1
cd backend
cp .env.example .env                             # set the JWT secrets and admin password
npm install
npm run seed:admin && npm run seed:events
npm run dev                                      # API on http://localhost:5000
npm run worker:dev                               # second terminal: email worker
cd ../frontend && npm install && npm run dev     # third terminal: http://localhost:5173
```

### Proofs and benchmarks
```bash
cd backend && npm run test:oversell              # 500 users race for 100 seats (needs the API running)
cd frontend && node scripts/walkthrough.mjs      # 16 user flows in a real browser, saves docs/screenshots
pwsh benchmarks/run-cache-bench.ps1              # cache off/on, rate-limiter cost (inside Docker)
pwsh benchmarks/run-scale-bench.ps1              # 1 vs 3 instances, failover (production stack)
```

## API overview
All under `/api/v1`. Errors always look like `{ "error": { "code": "SOLD_OUT", "message": "...", "details": ... } }`.

| Method | Path | Who | What |
|---|---|---|---|
| POST | `/auth/register` | public (5 / 10 min per IP) | Create an account (role is always `user`) |
| POST | `/auth/login` | public (5 / min per IP, 5 / 15 min per email) | Access token in JSON, refresh token in an httpOnly cookie |
| POST | `/auth/refresh` | refresh cookie | Rotate: new access + refresh token |
| POST | `/auth/logout` | refresh cookie | Revoke this session |
| GET | `/auth/me` | logged in | Current user |
| PATCH | `/users/:id/role` | admin | Promote / demote |
| GET | `/events?when=upcoming\|past\|all&category&q&page&limit` | public (120 / min per IP) | Cached list + live `seatsLeft`; `q` searches title and venue (not cached) |
| GET | `/events/:id` | public | Cached detail + live `seatsLeft` |
| GET | `/events/mine` | organizer, admin | Own events (not cached) |
| POST / PATCH / DELETE | `/events`, `/events/:id` | owner or admin | Seats only grow during a live sale; delete only without bookings or holds |
| GET | `/events/:id/bookings` | owner or admin | Who booked |
| POST | `/holds` | logged in (10 / min per user) | Hold 1-4 seats for 5 minutes |
| GET / DELETE | `/holds/:id` | own hold | Time left / release early |
| POST | `/holds/:id/pay` | own hold + `Idempotency-Key` (10 / min per user) | Mock pay -> booking; same key returns the same booking |
| GET | `/bookings/mine` | logged in | My bookings |
| GET | `/health` | public | 200 when MongoDB and Redis are reachable, else 503 |

## Key design decisions
Full list with alternatives: [DECISIONS.md](DECISIONS.md).
- **Modular monolith**: auth / events / bookings are modules of one codebase; the email worker is a second process of the same code.
- **Redis is the fast gate, MongoDB the truth.** Holds and counters live in Redis; MongoDB changes only on a confirmed booking, and its transaction re-checks capacity, so even a wrong Redis counter can't oversell. A lost counter is rebuilt from MongoDB.
- **Atomic Lua scripts** for hold / claim / release / rate limit: check and change in one step, safe across instances.
- **Idempotency key + unique indexes** (`(user, key)` and `holdId`): retries and double-clicks produce one booking.
- **Fail open for reads, fail closed for bookings**: if Redis is down, events are served from MongoDB but holds return 503.
- **Cache-aside** with delete-on-write and a 60 s TTL; single-flight on misses (no stampede).
- **Queue after commit** + `confirmationSentAt` + a repair script: emails are at-least-once and never block a booking.
- **Stateless APIs behind Nginx** with keep-alive tuned so the proxy always closes idle connections first.

## Limitations and future work
- **Hot document**: all payments for one event update one MongoDB document inside transactions; 100 simultaneous payments cause write conflicts (~11 attempts per payment inside Docker). Options: a per-event queue for the write, or move `soldSeats` out of the transaction with a reconciliation job.
- **Live seats by polling** every 5 s; Server-Sent Events would push changes instead.
- **Payments are mocked**; a real provider means webhooks and their own idempotency.
- **Single MongoDB and Redis node**: next steps are a 3-member MongoDB replica set (failover), Redis Sentinel or Cluster (the Lua scripts build some keys inside the script, which Cluster would need changed), and sharding events by id.
- **Splitting into services**: the module boundaries (auth, events, bookings, notifications) are where microservices would be cut; the queue already decouples notifications.
- **Outbox pattern** instead of the repair script, **TypeScript**, and automated end-to-end tests in CI.
