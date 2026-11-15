# Flash-Sale Ticket Booking System

A full-stack ticket booking platform built for **flash sales**: many users try to book a limited number of seats at the same moment. The system stays fast, never oversells, and is protected from abuse.

> Status: in development. See [PROGRESS.md](PROGRESS.md). Every design choice is explained in [DECISIONS.md](DECISIONS.md).

## Features
- Register / login with JWT access + refresh tokens, roles: user, organizer, admin
- Browse events with live "seats left"
- Temporary seat hold (5 minutes) with a countdown, mock payment, automatic release on expiry
- Confirmation email sent in the background
- Organizer / admin dashboard to create and manage events

## Tech stack
| Area | Choice |
|---|---|
| Backend | Node.js, Express (ES modules), Mongoose |
| Database | MongoDB (source of truth) |
| Cache / state | Redis (cache, atomic seat counter, holds, rate limits, sessions) |
| Queue | BullMQ + separate worker, Nodemailer |
| Frontend | React (Vite), Tailwind CSS |
| Infra | Docker, Docker Compose, Nginx (reverse proxy + load balancer) |
| Load testing | k6 |

## Architecture
_TODO (Phase 11): final ASCII diagram and request flow._

## Getting started

### Run everything in Docker (one command)
```bash
cp .env.example .env                 # fill in the two JWT secrets and an admin password
docker compose up -d --build         # MongoDB, Redis, API, email worker, Nginx + frontend
docker compose run --rm api1 node src/scripts/seedAdmin.js
docker compose run --rm api1 node src/scripts/seedEvents.js
# open http://localhost:8080
```

### Development setup (hot reload)

```bash
docker compose -f docker-compose.dev.yml up -d   # Redis + MongoDB (bound to 127.0.0.1; Mongo starts as a one-member replica set)
cd backend
cp .env.example .env                             # then set the JWT secrets and admin password
npm install
npm run seed:admin                               # first admin account
npm run seed:events                              # demo events, dates relative to today
npm run dev                                      # API on http://localhost:5000
npm run worker:dev                               # second terminal: email worker (preview links in its log)
cd ../frontend && npm install && npm run dev     # third terminal: http://localhost:5173
npm run test:oversell                            # second terminal: 500 users race for 100 seats, expect 0 oversold
```

## API overview
_TODO (Phase 11): endpoint table under `/api/v1`._

## Design decisions
_TODO (Phase 11): summary of the key decisions with links to [DECISIONS.md](DECISIONS.md)._
- Modular monolith (not microservices)
- Atomic seat counter in Redis so overselling is impossible
- Idempotency key + unique index to prevent double bookings
- Cache-aside with TTL and invalidation
- Queue + worker so emails never slow down booking

## Benchmarks
_TODO (Phase 11): final table. Measured so far (details and method in [BENCHMARKS.md](BENCHMARKS.md)):_

| Change | Result (k6, 50 virtual users, median of 3 runs) |
|---|---|
| Redis cache-aside on event reads | **5.9x throughput** (372 -> 2,211 req/s), **p95 latency 181 -> 35 ms** (80% lower) |
| Redis sliding-window rate limiting | 50 parallel logins: **exactly 5 pass, 45 get 429**; cost under full load: 2,212 -> 1,493 req/s, p95 42 -> 51 ms |
| Booking engine: Redis Lua hold + idempotent pay + MongoDB transaction | 500 users racing for 100 seats, every winner paying twice: **100 holds, 100 bookings, 0 oversold, 0 double bookings** (3 of 3 runs; the naive read-then-write version oversold by 400) |

## Scaling and future work
_TODO (Phase 11): where it could split into microservices; how MongoDB replication and sharding would scale the data layer (discussion only)._
