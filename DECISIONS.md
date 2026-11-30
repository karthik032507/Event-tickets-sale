# DECISIONS.md

Every decision: what I chose, the alternatives, and why. Interview prep material.

---

## D1. Repository layout
- **Phase:** 0 (Planning)
- **Chosen:** **Option A**: one repo, `/backend` (API + worker share code), `/frontend`, root `docker-compose.yml`.
- **Alternatives:**
  - B: three top-level apps (`/api`, `/worker`, `/frontend`). Clear separation, but the worker needs the same models/config, so either duplicate code or set up a shared package.
  - C: npm workspaces monorepo (`/apps/*`, `/packages/shared`). Industry-style, but too complex (workspace linking, Docker build contexts).
- **Why:** Project is a **modular monolith**. One backend codebase has two entry points (`server.js` for the API, `worker.js` for the worker), built from the same Dockerfile and run as two containers. No duplicate code, no workspace tooling.
- **Interview line:** "Same codebase, separate process. The worker scales on its own and can't slow down API responses."

---

## D2. Backend folder organisation
- **Phase:** 0 (Planning)
- **Chosen:** **Option B**: by layer (`routes/`, `controllers/`, `services/`, `models/`, plus `middleware/`, `config/`, `queues/`, `utils/`).
- **Alternatives:**
  - A: by module (`modules/auth`, `modules/events`, `modules/bookings`). Better visual story for a microservice split; I recommended it.
  - C: hybrid (by layer, module-prefixed filenames).
- **Why:** User already knows the layered structure from MERN, and B has no serious disadvantage. User's rule: switch to A only if B had a "crazy" disadvantage. Modules are still separated by filename (`auth.service.js`, `events.service.js`, `bookings.service.js`), so the microservice-split discussion stays possible.
- **Interview line:** "Layered architecture: routes, controllers, services, models. Business logic lives only in services, so each feature (auth/events/bookings) could be lifted into its own service later."

## D4. Roles (RBAC)
- **Phase:** 0 (Planning)
- **Chosen:** **Option B**: `user`, `organizer`, `admin`.
- **Alternatives:** A: user + admin (simplest, no ownership concept); C: user + organizer (nobody can moderate a bad event).
- **Why:** Matches the project brief. Organizer can edit only **their own** events (ownership check); admin can edit any. Ownership check is a classic interview topic.
- **Open point (Phase 2):** how organizers/admins get created. Registration must never let users choose their own role.
- **Interview line:** "Authentication proves who you are (JWT); authorization decides what you may do (role middleware plus an ownership check)."

## D5. User model and role storage
- **Phase:** 0 (Planning)
- **Chosen:** Fields `name`, `email` (unique, lowercase), `passwordHash` (`select: false`), `role` (single string enum: user / organizer / admin, default user), timestamps. Only index: unique on `email`.
- **Alternatives:** `roles` as an array (flexible, but more complex checks and not needed here).
- **Why:** Roles are levels, nobody needs two at once. `passwordHash` hidden by default so it can't leak into API responses by accident.
- **Interview line:** "I store only a bcrypt hash, hidden by default in queries, and a unique index on email prevents duplicate accounts and speeds up login."

## D6. Event model and sold-seat tracking
- **Phase:** 0 (Planning)
- **Chosen:** **Option B**: `totalSeats` + `soldSeats` (incremented with `$inc` when a booking is confirmed).
- **Fields:** `title`, `description`, `venue`, `eventDate`, `saleStartsAt`, `totalSeats`, `soldSeats`, `price`, `createdBy` (ref User), timestamps.
- **Indexes:** `{eventDate: 1}` (sorted public list), `{createdBy: 1}` (organizer dashboard).
- **Alternatives:** A: `totalSeats` only, count confirmed bookings each time (simpler, slower rebuild); C: `availableSeats` only (loses capacity, confusable with the Redis counter).
- **Why:** `$inc` is atomic in Mongo. Redis rebuild after a restart is `totalSeats - soldSeats`, with no scan over bookings. Mongo is written only on confirmed bookings, never on holds.
- **Interview line:** "Live availability is in Redis; Mongo only stores capacity and confirmed sales, so a Redis restart can be rebuilt quickly from Mongo."

## D7. Booking model and when it is created
- **Phase:** 0 (Planning)
- **Chosen:** **Option A**: a Booking is created in Mongo **only on confirm**. The hold lives only in Redis (under a `holdId`).
- **Fields:** `userId`, `eventId`, `quantity`, `totalAmount` (price snapshot x quantity), `idempotencyKey`, timestamps. No `status` field needed.
- **Indexes:** `{userId: 1, createdAt: -1}` (My Bookings), `{eventId: 1}` (bookings per event), **unique** `{userId: 1, idempotencyKey: 1}` (duplicate-payment guard).
- **Alternatives:** B: create a PENDING Booking at hold time (gives history of abandoned holds, but one Mongo write per hold and more states to sync).
- **Why:** Consistent with D6: Mongo only changes for confirmed sales, so the flash-sale path stays light.
- **Interview line:** "Holds are temporary so they live only in Redis with a TTL. Mongo gets a booking only when payment confirms, and a unique index on (user, idempotencyKey) guarantees one booking per payment attempt."

## D8. API prefix and versioning
- **Phase:** 0 (Planning)
- **Chosen:** **Option B**: `/api/v1/...`
- **Alternatives:** A: `/api/...` without a version (simpler, but breaking changes hit all clients).
- **Why:** Costs almost nothing, allows `/v2` later without breaking old clients. Nginx still routes everything under `/api`.
- **Interview line:** "I version the API in the URL so I can ship breaking changes as /v2 while old clients keep working."

## D9. Event deletion
- **Phase:** 0 (Planning)
- **Chosen:** **Option B**: `DELETE /api/v1/events/:id` allowed (owner or admin) only if `soldSeats = 0`. Also clears the event's Redis keys and cache.
- **Alternatives:** A: no delete (mistakes stay forever); C: soft delete with `deletedAt` (keeps history but every query must filter it).
- **Why:** Lets organizers fix mistakes without leaving bookings that point to a missing event.
- **Interview line:** "Events with confirmed bookings can't be deleted, so no booking is ever orphaned."

## D10. Redis key naming
- **Phase:** 0 (Planning)
- **Chosen:** **Option A**: plain colon-separated names, e.g. `event:42:seats`, `hold:{holdId}`, `cache:events:list`, `refresh:{userId}:{tokenId}`, `rl:{route}:{id}`.
- **Alternatives:** B: app prefix (`tickets:event:42:seats`), safer if Redis is shared, but longer.
- **Why:** Redis runs in our own container, so no clash risk. BullMQ uses its own `bull:` prefix.
- **Interview line:** "Consistent `type:id:field` key naming. The seat counter has no TTL; holds, cache, rate limits and sessions do."

## D11. Seat hold duration
- **Phase:** 0 (Planning)
- **Chosen:** **Option B**: **5 minutes**.
- **Alternatives:** A: 2 min (less hoarding, users rushed); C: 10 min (abandoners lock seats too long in a flash sale).
- **Why:** Comfortable for a mock payment while limiting how long abandoned holds block seats.
- **Interview line:** "Short hold = seats recycle fast but users are rushed; long hold = abandoners hoard seats. I chose 5 minutes."

## D12. Event cache TTL
- **Phase:** 0 (Planning)
- **Chosen:** **Option B**: **60 seconds** for the events list and event detail. Also invalidated on every event edit/delete. Live "seats left" is never cached.
- **Alternatives:** A: 30 s (fresher, less DB relief); C: 5 min (most relief, stale if invalidation fails).
- **Why:** Invalidation handles normal updates; the TTL is a safety net for when invalidation fails.
- **Interview line:** "Cache-aside with a 60 s TTL plus explicit invalidation on update, so staleness is bounded even if invalidation fails."

## D13. How MongoDB and Redis run during development
- **Phase:** 1 (Backend foundation)
- **Chosen:** **Redis in a Docker container** (`docker-compose.dev.yml`), **MongoDB on Atlas** (free cloud cluster).
- **Alternatives:** all-Docker (same as final setup); local Windows installs (Redis is awkward on Windows); all-cloud.
- **Trade-off flagged:** Atlas adds network latency and the free tier throttles operations, which would distort load-test numbers (the cache would look better than it really is). The project scope also requires Mongo in Docker with a named volume (Phase 9).
- **Plan:** use Atlas for development; before the first benchmark (Phase 4) switch Mongo to a local container so numbers are honest. To be confirmed with the user at that point.
- **Interview line:** "I developed against a managed Atlas cluster and benchmarked against a local container, so network latency didn't inflate my results."

## D14. Dev auto-restart tool
- **Phase:** 1 (Backend foundation)
- **Chosen:** **nodemon** (dev dependency).
- **Alternatives:** `node --watch` (built into Node, no dependency).
- **Why:** Familiar from MERN work.

## D15. Redis Docker image
- **Phase:** 1 (Backend foundation)
- **Chosen:** **Option A**: `redis:7-alpine`.
- **Alternatives:** `redis:7` (Debian, larger); `redis:latest` (version can change, not reproducible).
- **Why:** Small, stable, and pinned to a major version so everyone gets the same Redis.
- **Interview line:** "I pin image versions instead of using `latest` so builds are reproducible."

## D16. Redis persistence in development
- **Phase:** 1 (Backend foundation)
- **Chosen:** **Option A**: no persistence (data lives in memory only).
- **Alternatives:** B: named volume with AOF (data survives restarts, but hides the recovery case).
- **Why:** Redis is not the source of truth; restarting it is a free test of the rebuild-from-Mongo logic.
- **To revisit:** explain RDB vs AOF when we reach the Redis-restart edge case (Phase 5).

## D17. Where `.env` lives
- **Phase:** 1 (Backend foundation)
- **Chosen:** **Option A**: `backend/.env` (plus a committed `backend/.env.example`). The frontend will get its own `.env`.
- **Alternatives:** B: one `.env` in the project root (simpler for Compose, but mixes the settings of all apps).
- **Why:** Each app owns its settings, which fits one Dockerfile per service. Compose will point at the file with `env_file` in Phase 9.
- **Interview line:** "Config comes from environment variables. `.env` is git-ignored; `.env.example` documents the required names without secrets."

## D18. Loading `.env`
- **Phase:** 1 (Backend foundation)
- **Chosen:** **Option A**: the `dotenv` package (`import "dotenv/config"`).
- **Alternatives:** B: Node's built-in `--env-file` flag (no dependency, but every script must carry the flag).
- **Why:** Works the same with nodemon, plain node and Docker (Compose injects variables, dotenv just finds no file).

## D19. Validation library
- **Phase:** 1 (Backend foundation)
- **Chosen:** **Option A**: **zod**, for env validation now and request bodies from Phase 2.
- **Alternatives:** B: Joi (older, larger); C: manual checks (verbose, error-prone).
- **Why:** One modern tool for config and request validation; `z.coerce` converts env strings to numbers. User is new to zod, so it is taught as we use it.
- **Interview line:** "I validate on the server even though the frontend validates too, because the frontend can be bypassed. Env config is validated at startup so the app fails fast."

## D20. Logging library
- **Phase:** 1 (Backend foundation)
- **Chosen:** **Option A**: **pino** (+ `pino-pretty` as a dev dependency for readable dev output).
- **Alternatives:** B: winston (popular, slower, more setup); C: morgan + console (not structured, no levels).
- **Why:** Very low overhead (matters under load tests), JSON by default, `pino-http` for request logs later.
- **Interview line:** "Structured JSON logs with levels so logs from 3 instances can be searched and filtered."

## D21. Log levels
- **Phase:** 1 (Backend foundation)
- **Chosen:** **Option A**: `debug` in development, `info` in production.
- **Alternatives:** B: info everywhere; C: debug in dev, warn in production.
- **Open point (Phase 2):** use pino `redact` to hide passwords/tokens in logs.

## D22. Mongo unreachable at startup
- **Phase:** 1 (Backend foundation)
- **Chosen:** **Option A**: log a fatal error and `process.exit(1)`; Docker's restart policy retries. Drops while running: Mongoose auto-reconnects, we log `disconnected` / `reconnected`.
- **Alternatives:** B: retry with backoff in code; C: start without a DB (bad practice).
- **Interview line:** "Fail fast at startup and let the orchestrator restart the container; Mongoose handles reconnects at runtime."

## D23–D31. Phase 1 batch (fast mode, all recommended options chosen)
| # | Decision | Chosen | Alternatives | Why |
|---|---|---|---|---|
| D23 | Redis client | **ioredis** | node-redis | BullMQ requires ioredis; one client everywhere |
| D24 | Redis down at startup | **Fail fast, exit(1)** | start anyway | Consistent with D22; booking can't work without Redis |
| D25 | Error response shape | **`{ error: { code, message, details? } }`** | `{ success:false, message }` | Machine-readable code for the frontend |
| D26 | Stack traces in responses | **Development only** | never | Leaks internals in production |
| D27 | Express version | **Express 5** | Express 4 + asyncHandler | Async errors reach the error handler automatically |
| D28 | `/health` | **Checks Mongo + Redis, 200 / 503** | always 200 | Docker/Nginx can pull a broken instance out of rotation |
| D29 | Graceful shutdown limit | **10 s, then force exit** | 5 s, no limit | Matches Docker's default stop timeout |
| D30 | helmet + CORS | **Now, origin from `CLIENT_ORIGIN`** | Phase 8 | Security from day one |
| D31 | HTTP request logs | **pino-http** (health checks skipped) | none | Every request with timing; level can be lowered before benchmarks |

Also added (standard practice, not a separate choice): `unhandledRejection` / `uncaughtException` log fatal and exit; `enableOfflineQueue: false` on Redis so commands fail fast while disconnected.

## D32–D42. Phase 2 batch: Auth & RBAC (all recommended options chosen)
| # | Decision | Chosen | Alternatives | Why |
|---|---|---|---|---|
| D32 | JWT library | **jsonwebtoken** | jose | MERN standard, already familiar |
| D33 | Access token lifetime | **15 min** | 5 min, 1 h | Can't be revoked, so keep it short |
| D34 | Refresh token lifetime | **7 days** (Redis TTL matches) | 1 day, 30 days | Stay logged in for a week |
| D35 | Token storage in the browser | **Access in memory, refresh in httpOnly cookie** | both in localStorage, both in cookies | XSS can't read httpOnly cookies |
| D36 | Refresh rotation | **Rotate on every refresh** (old token deleted with atomic DEL) | reuse until expiry | Stolen refresh token works at most once |
| D37 | Hashing | **bcryptjs, cost 10** | native bcrypt, cost 12 | No native build issues; ~70 ms per hash |
| D38 | Creating admins/organizers | **Seed script for first admin; admin promotes via `PATCH /api/v1/users/:id/role`** | manual DB edits, role at signup + approval | Nobody can self-assign a role |
| D39 | Password rule | **8–72 characters** | complexity rules | Length matters most; 72 = bcrypt's byte limit |
| D40 | Wrong-login message | **Always "Invalid email or password"** | separate messages | Prevents user enumeration |
| D41 | Log redaction | **Yes**: authorization, cookie, set-cookie, password | none | Credentials never in logs |
| D42 | Logout | **Delete this device's refresh token** | all sessions | Normal behavior |

Implementation details worth knowing (not separate choices): refresh tokens are JWTs with a `jti` stored as `refresh:{userId}:{jti}` in Redis; cookie is `sameSite: strict`, `path: /api/v1/auth`, `secure` from `COOKIE_SECURE`; logout and refresh use only the cookie (they work after the access token expires); login always runs bcrypt (dummy hash for unknown emails) to equalize timing; admins can't change their own role; register relies on the unique email index instead of a pre-check.

## D43–D48. Phase 3 batch: Events (recommended options, D44 changed to a hybrid)
| # | Decision | Chosen | Alternatives | Why |
|---|---|---|---|---|
| D43 | Price storage | **Whole rupees, integer** (`500`) | paise integer, decimal | Floats give rounding errors; ticket prices have no paise |
| D44 | Public list scope | **Hybrid: `?when=upcoming` (default) \| `past` \| `all`** + `npm run seed:events` (dates relative to today) | upcoming only, all | User's point: a demo must not look empty. Default still shows bookable events; past events can't be booked (enforced in Phase 5) |
| D45 | Pagination | **`?page&limit` (skip/limit)** | cursor-based, none | Simple and cacheable at our size; cursor scales better for millions of rows |
| D46 | Page size | **Default 20, max 50** | 10/100 | Caps response size |
| D47 | Date rules | **`eventDate` in the future, `saleStartsAt` < `eventDate`** (missing `saleStartsAt` = now) | none | Blocks nonsense data; PATCH checks against the stored values |
| D48 | Editing after sales | **All editable, `totalSeats` >= `soldSeats`** | lock after sale starts | Check is inside the update filter (`soldSeats: {$lte: newTotal}`), so it's atomic |

Implementation details: ownership (owner or admin) is checked in the service, not middleware, because it needs the event from the DB; `soldSeats` and `createdBy` can't be set by clients (zod strips unknown fields); delete uses `deleteOne({_id, soldSeats: 0})` (atomic, D9); `seatsLeft = totalSeats - soldSeats` for now, the Redis counter takes over in Phase 5; `GET /events/:id/bookings` is deferred to Phase 5 with the Booking model; `validate(schema, "query")` puts parsed query data on `req.validatedQuery` because Express 5's `req.query` is read-only.

## D49–D55. Phase 4 batch: Redis caching + first benchmark (all recommended options chosen)
| # | Decision | Chosen | Alternatives | Why |
|---|---|---|---|---|
| D49 | Where Mongo runs | **Local container `mongo:7`** + named volume `mongo-data` (in `docker-compose.dev.yml`); Atlas URI kept as a comment in `.env` | keep Atlas | Internet latency to Atlas would inflate the cache gains (resolves the D13 caveat) |
| D50 | What is cached | **Public list pages + event detail** | detail only | The list is the busiest page in a flash sale |
| D51 | List invalidation | **`SCAN` for `cache:events:list:*` + `DEL`** | version key (`cache:events:ver`) | Simple, few list keys. `KEYS` is never used: it blocks Redis |
| D52 | Redis down during a cache read | **Fail open**: read Mongo, `X-Cache: BYPASS` | return an error | A cache is an optimization, not a dependency. Bookings will fail closed (Phase 5) |
| D53 | Cache on/off for benchmarks | **`CACHE_ENABLED` env flag** (default true) | code edits/branches | Same code, one variable changed: fair comparison |
| D54 | Cache visibility | **`X-Cache: HIT / MISS / BYPASS` header** | none | Visible in DevTools, useful in demos |
| D55 | Benchmark | **k6, 50 VUs, 30 s, list + detail, cache off vs on, 5 s warm-up + 3 runs, median reported** | 1 run, averages | p95 matters more than the average; 3 runs smooth out noise |

Implementation details: keys `cache:events:list:{when}:{page}:{limit}` and `cache:events:{id}`, TTL 60 s (D12); `seatsLeft` is added after the cache read, so it is never cached; writes go to Mongo first, then delete (not update) the cached copies; ownership checks and "my events" always read Mongo; a failed invalidation only logs a warning (the TTL bounds staleness); 404s are not cached; the cache write after a miss is not awaited. Dev Redis and Mongo ports are bound to `127.0.0.1` (no password, so never exposed to the network), and `.env` uses `127.0.0.1` instead of `localhost` (avoids Node resolving to IPv6 `::1`). Benchmarks run in production mode against a separate `flashsale_bench` database (1000 events, seeded by `src/scripts/seedBench.js`, which refuses any DB not ending in `_bench`), via `benchmarks/run-cache-bench.ps1`, **entirely inside Docker's network** (API in `node:24-alpine` with the code copied into the `flashsale-bench-app` volume, k6 in `grafana/k6:2.3.0`, throwaway JWT secrets, no `.env`). Reason, found during the phase: on this machine Docker Desktop's host-to-container forwarding added 13-18 ms per round trip (0.26 ms container-to-container), and reading `node_modules` through a Windows folder mount took minutes; the first attempt through port forwarding was discarded. Results: [BENCHMARKS.md](BENCHMARKS.md).

## D56–D66. Phase 5 batch: Booking engine (all recommended options chosen)
| # | Decision | Chosen | Alternatives | Why |
|---|---|---|---|---|
| D56 | Atomic hold | **Lua script** (`createHold.lua`): "no active hold?" + "enough seats?" + `DECRBY` + create the hold, as one Redis command | `WATCH`/`MULTI` (retries under load), `DECRBY` then undo (counter goes negative) | Redis runs a script without anything in between; the counter never drops below 0 and nothing needs undoing |
| D57 | Limits per user | **Max 4 seats per hold, one active hold per user per event** (`user:{userId}:hold:{eventId}`, TTL = hold time) | 10 seats, unlimited holds | One person or bot can't lock a big part of the sale |
| D58 | Returning the seats of expired holds | **Sorted set `holds:expiring` (holdId -> expiry ms) + a sweeper every 5 s in every API instance**; release via `endHold.lua` (status check + delete + `INCRBY` in one step) | keyspace notifications (lost if nobody listens, heard by every instance), BullMQ delayed jobs (Phase 7) | Catches up after downtime; each hold is released exactly once even when 3 instances sweep at the same moment |
| D59 | Order of the pay steps | **Claim the hold in Redis (`held` -> `paying`) -> charge -> MongoDB transaction -> delete the hold.** Declined charge or failed Mongo write -> hold back to `held` | Mongo first, then consume the hold | Pay and the sweeper race for the hold; Redis lets exactly one win. Mongo-first could sell seats the sweeper is releasing at that moment |
| D60 | The Mongo write | **Transaction: `$inc soldSeats` (guarded by `soldSeats + qty <= totalSeats` in the filter) + insert Booking** | two writes + repair job | All-or-nothing. Needs a replica set: local Mongo converted to a one-member replica set (`--replSet rs0`, `rs.initiate` from the Compose healthcheck, `?directConnection=true` in the URI); Atlas is always a replica set |
| D61 | Idempotency key | **Required `Idempotency-Key` header (UUID), one per payment attempt**; unique index `(user, idempotencyKey)`; same key -> same booking + `Idempotent-Replayed: true` | optional | Double-clicks and client retries produce one booking (the Stripe approach) |
| D62 | Mock payment | **Succeeds after 300 ms; `simulateFailure: true` -> 402 `PAYMENT_FAILED` and the hold goes back to `held`** | instant success | The failure path can be demoed |
| D63 | Missing seat counter | **Rebuilt lazily: `SET NX` of `totalSeats - soldSeats` read from Mongo** (never from the cache) when a hold finds no counter; single-flight per process | rebuild everything at startup | Also covers a Redis restart while the API keeps running; `NX` means only the first of 3 instances writes it |
| D64 | Redis persistence | **None in dev (snapshots explicitly disabled); AOF `everysec` in the final Docker setup (Phase 9)** | RDB, none anywhere | RDB can lose minutes of holds, AOF everysec at most 1 s. Found now: the `redis:7-alpine` image snapshots by default, so D16 "no persistence" only became true with `--save ""` |
| D65 | `totalSeats` during a live sale | **Can only increase once the sale has started** (`SALE_IN_PROGRESS` otherwise); the Redis counter grows by the difference (`addSeats.lua`, only if a counter exists) | allow decreases when enough seats are free | A decrease could remove seats people are holding right now |
| D66 | Proof of no oversell | **`npm run test:oversell`: 500 users race for 100 seats, then every winner pays twice at once with the same key and retries** | smaller test | 100 holds, 400 `SOLD_OUT`, 100 bookings, 0 oversold, 0 double bookings in 3 of 3 runs; the naive read-check-write version oversold by 400 ([BENCHMARKS.md](BENCHMARKS.md)) |

Implementation details: Redis keys `event:{id}:seats` (no TTL), `hold:{holdId}` (hash: userId, eventId, quantity, unitPrice, expiresAt, status `held` or `paying`), `user:{userId}:hold:{eventId}`, `holds:expiring`. All Redis access for booking lives in `src/redis/holdStore.js` (Lua scripts in `src/redis/lua/`, registered with ioredis `defineCommand`), and it **fails closed**: Redis unreachable -> 503 `BOOKING_UNAVAILABLE` (event reads keep failing open). A hold that stays `paying` for 60 s (the server crashed mid-payment) is resolved by the sweeper: Booking found in Mongo -> hold deleted and the seats stay sold; no Booking -> seats returned. The Mongo transaction is the **final guard**: if Redis ever granted seats Mongo doesn't have, pay returns 409 `SEATS_UNAVAILABLE` and the (mock) payment is refunded. A unique index on `holdId` blocks a second booking per hold; a key reused for a different hold is 422 `IDEMPOTENCY_KEY_REUSED`; paying an expired hold is 410 `HOLD_EXPIRED`; a second click while the first is paying is 409 `PAYMENT_IN_PROGRESS`. Live `seatsLeft` comes from the counters with one `MGET` per page (fallback `totalSeats - soldSeats`); holds are refused before `saleStartsAt` (409 `SALE_NOT_STARTED`) and after `eventDate` (409 `EVENT_ENDED`); an event with active holds can't be deleted (409 `EVENT_HAS_HOLDS`), and deleting one removes its counter. Hold time is `HOLD_TTL_SECONDS` (default 300; the functional tests use 8). Found while measuring: 100 payments for one event at the same instant contend on that one event document inside transactions (MongoDB write conflicts + driver retries, ~17-22 transaction attempts per payment); numbers and mitigations in BENCHMARKS.md. Also in this phase: `singleFlight` for cache misses (one Mongo load per key per process, stops a stampede), and the git repository with one commit per phase.

## D67–D73. Phase 6 batch: Rate limiting (all recommended options chosen)
| # | Decision | Chosen | Alternatives | Why |
|---|---|---|---|---|
| D67 | Algorithm | **Sliding window log**: a sorted set of request timestamps per client, trimmed + counted + appended in one Lua step (`rateLimit.lua`) | fixed window (`INCR` + `EXPIRE`: allows 2x the limit across a window edge), token bucket (allows bursts, more state) | Exact, no edge bursts, at most `limit` entries per key, `Retry-After` is exact (oldest timestamp + window) |
| D68 | Routes and limits | login **5/min per IP** and **5/15 min per email**; register 5/10 min per IP; `POST /holds` 10/min per user; pay 10/min per user; public `GET /events*` 120/min per IP (`READ_LIMIT_PER_MIN`) | one global limit | Each route has its own abuse pattern: brute force (IP), credential stuffing (email, across IPs), seat hoarding (user), scraping (IP) |
| D69 | Who is one client | **User id when logged in, otherwise the IP**; `app.set("trust proxy", 1)` only when `TRUST_PROXY=true` (Phase 10, behind Nginx) | always IP | Trusting `X-Forwarded-For` on a directly reachable server lets anyone pick their own IP |
| D70 | Response | **429 `RATE_LIMITED` + `Retry-After` (seconds) + `RateLimit-Limit / Remaining / Reset`** on every limited route; a route with two limiters reports the tighter one | plain 429 | Clients can back off before hitting the limit |
| D71 | Redis down | **Fail open** (allow, log a warning) | fail closed | Bookings are already 503 without Redis; a Redis outage must not also kill reads and logins |
| D72 | Build vs library | **Own middleware** `rateLimit({ name, limit, windowSec, keyBy })`, ~40 lines on the Lua script | `express-rate-limit` + `rate-limit-redis` | Every line is explainable in an interview, reuses our Redis layer |
| D73 | Proof and numbers | **Burst test** (50 parallel logins: exactly 5 pass, 45 get 429) **+ the k6 runner with a third mode** (cache on + limiter on, `RATE_LIMIT_ENABLED` flag) to measure the overhead per request | burst test only | "The limiter costs X ms of p95" is a measured number ([BENCHMARKS.md](BENCHMARKS.md)) |

Implementation details: keys `rl:{name}:{client}` (D10), TTL = window, so idle clients clean themselves up; `RATE_LIMIT_ENABLED=false` switches it off for benchmarks (like `CACHE_ENABLED`). The per-email login limiter runs after validation, so the email is normalized (`ADMIN@X.COM` and `admin@x.com` share one key). Found while testing: Node reports IPv4 clients on a dual-stack socket as `::ffff:127.0.0.1`, so `byIp` strips the prefix. For the overhead benchmark the per-IP read limit is raised to 100 million (k6 is one IP), so the run measures the Lua round trip, not 429s. Functional test scripts that log in more than 5 times a minute must run the API with `RATE_LIMIT_ENABLED=false`.

## D74–D80. Phase 7 batch: Queue, worker, confirmation email (all recommended options chosen)
| # | Decision | Chosen | Alternatives | Why |
|---|---|---|---|---|
| D74 | Queue library | **BullMQ** (6.x) on the existing Redis, queue `emails` (keys `bull:emails:*`) | Redis list + own loop, RabbitMQ | Retries, backoff, delayed and failed job states for free, no new infrastructure |
| D75 | When the job is added | **After the booking transaction commits** (`payForHold`, step 6) | inside the transaction | A job for a rolled-back booking would email a ghost. Remaining gap (crash between commit and `add`, or Redis down at that moment) is closed by `npm run email:requeue` |
| D76 | Worker | **Separate process `src/worker.js`** (`npm run worker`), same codebase, concurrency 5 | inside the API | Slow or broken SMTP can't slow a booking response; scales on its own |
| D77 | Retries | **5 attempts, exponential backoff from 2 s** (2, 4, 8, 16 s); completed jobs kept 1 day, failed 1 week | none | Email providers flake; the booking itself is already safe |
| D78 | No duplicate emails | **jobId = bookingId** (BullMQ ignores a second job with the same id) **+ `booking.confirmationSentAt`**, checked by the worker before sending | random ids | The job id only protects while BullMQ keeps the job; the booking field protects forever. Delivery is at-least-once: a crash between send and the update can repeat one email, never lose one |
| D79 | Mail transport | **Nodemailer; real SMTP when `SMTP_HOST` is set, otherwise Ethereal** (fake inbox, preview link per email) | Mailtrap, console only | No signup, real SMTP path exercised, demo-able |
| D80 | Proof | **18 checks**: send + preview link, dedupe, worker down during pay, SMTP down -> retries -> recovery, unrecoverable job, repair script | happy path only | Every failure mode is shown, not assumed |

Implementation details: the API's queue connection uses `enableOfflineQueue: false`, so a Redis outage makes `add()` fail at once instead of hanging the payment response; `enqueueBookingEmail` never throws (the booking is paid, the email must not turn it into an error). The worker's connection needs `maxRetriesPerRequest: null` (BullMQ uses blocking commands). A missing booking throws `UnrecoverableError` (no retries). `npm run email:requeue` queues bookings older than 2 minutes with `confirmationSentAt: null` and retries failed jobs. Found while testing: the worker crashed every job with "Schema hasn't been registered for model User" because `populate()` needs the referenced models registered in that process; the API registers them through its routes, the worker now imports them itself. BullMQ stores `attemptsMade` as `atm` in the job hash. `msgpackr-extract` (optional native speed-up pulled in by BullMQ) was left unapproved; it falls back to pure JS.

## D81–D90. Phase 8 batch: Frontend (all recommended options; user delegated the remaining phases)
| # | Decision | Chosen | Alternatives | Why |
|---|---|---|---|---|
| D81 | Language / setup | **JavaScript, Vite 8, React 19**, `frontend/` next to `backend/` | TypeScript | Familiar from MERN; TS listed as future work |
| D82 | Server data | **TanStack Query 5** (query keys per page/tab, `refetchInterval`, invalidation after writes) | `fetch` + `useEffect` | Caching, loading/error states and refetching without hand-written state |
| D83 | Reaching the API | **Vite dev proxy `/api` -> `127.0.0.1:5000`** (Nginx does the same in production) | direct calls + CORS | Same origin: no CORS, the httpOnly refresh cookie just works |
| D84 | Session | **Access token in memory; `/auth/refresh` on page load; on `401 TOKEN_EXPIRED` refresh once and retry; parallel refreshes share one call** | localStorage | XSS can't read it. The shared refresh matters: refresh tokens rotate, so two parallel refreshes (React StrictMode runs effects twice) would log the user out |
| D85 | Live seats | **Poll the event every 5 s** | SSE, WebSockets | The detail is cached server-side and the seat number is one Redis read, so polling is cheap |
| D86 | Checkout | **Countdown from the server's `secondsLeft`** (immune to a wrong client clock); **Idempotency-Key per attempt in sessionStorage per hold** (a refresh mid-payment reuses it; a decline starts a new attempt); "simulate decline" toggle | client timer, new key per click | Each piece maps to a backend guarantee |
| D87 | Pages | Events (upcoming/past, pages), event detail, login/register, checkout, my bookings, organizer: my events, create/edit, bookings per event | fewer | Covers every API; role changes stay API-only |
| D88 | Styling | **Tailwind 4 only** (`@tailwindcss/vite`) | + shadcn/ui | Few screens |
| D89 | Errors | **One map from API error codes to messages** (`src/api/errors.js`); 429 shows a live "try again in N s" | raw messages | Uses the machine-readable codes from Phase 1 |
| D90 | Proof | **`npm run build` + `frontend/scripts/walkthrough.mjs`**: playwright-core drives the installed Edge (no browser download, no test framework) through 12 flows, checks the screen and saves `docs/screenshots/*.png` | Playwright test suite | 12 of 12 pass; screenshots double as README images |

Implementation details: routes in `src/main.jsx`, guards in `components/Layout.jsx` (`RequireAuth` with roles; the server still enforces everything), all requests through `src/api/client.js`. `crypto.randomUUID` exists only on https/localhost, so the client has a v4 fallback for LAN access. The organizer edit form PATCHes only changed fields (resending `totalSeats` during a live sale would be refused). `datetime-local` inputs are converted between local time and UTC ISO. The walkthrough fast-forwards one hold's expiry in Redis instead of shortening every hold. Also: demo events got real descriptions; the build is ~100 KB of gzipped JS.

## D91–D96. Phase 9: Dockerize (decided by Claude, user delegated)
| # | Decision | Chosen | Alternatives | Why |
|---|---|---|---|---|
| D91 | Images | **Multi-stage on `node:24-alpine`.** Backend: deps stage (`npm ci --omit=dev`) + runtime with only `node_modules` + `src`, runs as user `node`, `CMD ["node", ...]`; one image for API and worker. Frontend: Node build stage -> `nginx:1.29-alpine` with only `dist/` | single stage, `npm start` | Web image 93 MB vs 411 MB for the build stage (77% smaller); no compilers or source in production; `node` as PID's child gets SIGTERM (npm would swallow it) |
| D92 | Compose | **One `docker-compose.yml` for the whole stack**, separate from the dev file; only Nginx published (`8080`) | publish every port | Mongo/Redis have no passwords and are reachable only inside Docker's network |
| D93 | Lifecycle | **`restart: unless-stopped`, healthchecks on every service, `depends_on: service_healthy`, `init: true`, `stop_grace_period: 15s`** | none | Start order is real (API waits for a primary Mongo), crashes restart, `docker stop` triggers the graceful shutdown |
| D94 | Data | **Mongo one-member replica set + volume; Redis AOF `everysec` + volume, snapshots off** (D64) | RDB | A Redis crash loses at most ~1 s of holds |
| D95 | Secrets | **Root `.env` (git-ignored), `${VAR:?}` so Compose refuses to start without the JWT secrets**; `.env.example` committed | secrets in the compose file | Never in git; fails loudly instead of running with empty secrets |
| D96 | Observability | **`INSTANCE_ID` per container: `instance` field on every log line + `X-Served-By` response header** | none | With several APIs behind Nginx, you can see who answered |

Verified: 12 of 12 browser flows through Nginx on :8080; a value written to Redis survives `docker compose restart redis` (AOF); `kill -9` of Node inside api1 -> container restarted and healthy again; `docker compose stop api1` logs the full graceful shutdown. Seeding inside Docker: `docker compose run --rm api1 node src/scripts/seedAdmin.js` (and `seedEvents.js`).

## D97–D101. Phase 10: Nginx + 3 API instances (decided by Claude, user delegated)
| # | Decision | Chosen | Alternatives | Why |
|---|---|---|---|---|
| D97 | Instances | **3 explicit services `api1..3`** (YAML anchor, one image) | `--scale api=3` | Named instances show up in `X-Served-By` and logs; matches the planned "3 counters" picture |
| D98 | Balancing | **Round robin** (Nginx default), `keepalive 64` upstream connections, passive health checks `max_fails=3 fail_timeout=10s`, `resolve` with Docker's DNS (re-resolved every 10 s) | `least_conn`, `ip_hash` | Requests are short and similar; no stickiness needed because the APIs are stateless |
| D99 | Retries | **`proxy_next_upstream error timeout`**, no `non_idempotent` | retry everything | A GET is retried on another instance when one is down; a POST that may have run is never resent (could hold seats twice) |
| D100 | Keep-alive | **Node `keepAliveTimeout` 65 s, `headersTimeout` 66 s > Nginx upstream `keepalive_timeout` 30 s** | defaults (Node 5 s) | Found by the 3-instance oversell test: 1 POST in 500 got a 502 from the keep-alive race. The proxy must close idle connections first |
| D101 | Client IP | **Nginx appends `$proxy_add_x_forwarded_for`; API `TRUST_PROXY=true` (trust 1 hop)** | trust all hops | Express takes the entry Nginx wrote; forged entries from the client are ignored |

Verified: 30 requests -> 10 / 10 / 10 across api1/api2/api3; the oversell test through Nginx across 3 instances: 0 oversold, 0 double bookings in 3 of 3 runs, 0 bad-gateway responses after the keep-alive fix. Compose overrides (`MONGO_URI`, `READ_LIMIT_PER_MIN`, `API_UPSTREAMS`) let the Phase 11 benchmark run the same stack against a separate database and with 1 or 3 instances.

## D105–D111. UI v2: professional redesign (user request after Phase 12, decided by Claude)
User feedback: the UI didn't look like a real ticketing site, and "Hold 1 seat for 5 minutes" isn't how real sites word it.
| # | Decision | Chosen | Why |
|---|---|---|---|
| D105 | Visual direction | **Original dark, cinematic design** (Space Grotesk + Inter, pink-to-orange brand gradient, poster-led cards); genre conventions of ticketing sites, no copied branding | Events are the product; posters carry the page |
| D106 | Event images | **Generated SVG poster art**: category picks colours + motif (rings, stripes, sunburst, arches, confetti), the event id seeds the randomness | No image uploads/storage needed; every event looks distinct and stable |
| D107 | Booking wording and flow | **"Book now · ₹5,000"** with a +/- stepper; the reservation (API: hold) starts on click and its 5-minute timer is shown on the payment step ("Complete payment in 4:58"); "Cancel reservation" instead of "Release seats" | How real ticketing sites work: the timer is a payment deadline, not a feature the user picks |
| D108 | Payment step | **Card / UPI tabs with Stripe-style test cards** (`4242…` succeeds, `4000 0000 0000 0002` -> `simulateFailure`) instead of a "simulate decline" checkbox; processing overlay; 3-step progress | Looks and behaves like a real sandbox payment |
| D109 | After payment | **E-ticket with a real QR code** (`qrcode`, encodes the booking id), "Add to calendar" (.ics), "My tickets" with upcoming / past | What users expect to keep |
| D110 | Discovery | **Search (`q`, title + venue, regex-escaped, not cached) and categories** (new `category` field, enum, default `other`; category pages are cached under their own key); availability labels instead of raw counts ("Selling fast", "Only N left", "Coming soon" + countdown) | Browsing like a real catalogue; search strings would flood the cache with one-off keys |
| D111 | States and polish | Skeleton loaders, "you already have tickets reserved -> continue to payment", sticky mobile booking bar, user menu, footer, 404, organizer stats (revenue, sold, reserved now, sales live) with sold bars, live poster preview in the event form | The cases real sites handle |

Verified with the rewritten walkthrough (`frontend/scripts/walkthrough.mjs`, Edge, through Nginx): 16 of 16 flows, 17 screenshots in `docs/screenshots/`. Seed data: 11 demo events with categories at 7:30 pm IST, one pre-sale event to show the countdown.

## D112. Free hosting: Vercel + Render + Atlas
- **Chosen:** frontend on Vercel with a `/api/*` rewrite to a Render web service (same origin for the browser, so the strict refresh cookie works); API on Render free with `RUN_WORKER_IN_API=true` (the same worker code started inside the API, since free Render has no background workers); MongoDB Atlas M0 (replica set, transactions work); Render Key Value via `REDIS_URL` (`noeviction`).
- **Alternatives:** a VPS running `docker compose` (full architecture, costs money or needs Oracle's free tier); frontend calling Render directly (cross-site cookie breaks).
- **Trade-offs:** cold starts on free Render, one API instance, IP-based rate limits see Vercel's edge IPs. The Docker stack stays the reference architecture and the source of every benchmark number.
- **Verified locally:** API with `REDIS_URL` (and a deliberately wrong `REDIS_HOST`) + `RUN_WORKER_IN_API=true`: booking paid, email sent by the in-process worker, `confirmationSentAt` set. Steps: [DEPLOY.md](DEPLOY.md).

## D3. Testing approach
- **Phase:** 0 (Planning)
- **Chosen:** No test framework (no Jest/Mocha). User is new to testing and delegated the choice. Correctness is proven by a plain Node script (oversell check) plus k6 load tests, both inside `/benchmarks`.
- **Alternatives:** Jest/Vitest + Supertest (unit and API tests); k6 only.
- **Why:** Less to learn, and every script produces a number we can explain. Can be revisited after Phase 5 if user wants to learn a framework.
- **Interview line (as measured):** "I verified no overselling by having 500 users race for 100 seats, each winner paying twice at once, across 3 API instances: 100 bookings, 0 oversold, 0 double bookings. The naive read-then-write version oversold by 400."
- **Outcome:** kept for the whole project. Proofs are scripts that print PASS/FAIL and save JSON: `npm run test:oversell`, the functional PowerShell suites used during development, `frontend/scripts/walkthrough.mjs` (12 browser flows), and the k6 runners.

## D102–D104. Phase 11: Final benchmarks (decided by Claude)
| # | Decision | Chosen | Why |
|---|---|---|---|
| D102 | What to measure at the end | **The production stack itself** (Nginx + cache + limiter + live seats), 1 vs 3 instances, plus a failover run | Numbers for what actually ships, not a stripped-down API |
| D103 | Load | **100 VUs** (50 would not saturate 3 instances), same read script as Phase 4, separate `flashsale_bench` DB, read limit raised because k6 is one IP | Comparable to earlier runs; demo data untouched |
| D104 | Reporting | **Median of 3, CPU per container, honest ceiling**: 1.53x measured, explained by every process sharing one laptop; linear scaling on separate machines is stated as expected, not measured | Only measured claims |
