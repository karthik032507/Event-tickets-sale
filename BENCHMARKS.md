# Benchmarks

Every number here was **measured** on the machine described, with the script linked. Nothing is estimated.
Absolute numbers depend on the machine; the claim is always the **relative change** under identical conditions.

---

## Phase 4: Redis cache for event reads (cache OFF vs ON)

**Question:** how much does cache-aside in Redis speed up the two public read endpoints?

### Setup
| | |
|---|---|
| Machine | Intel Core i5-13420H (12 threads), 16 GB RAM, Windows 11, Docker Desktop (Linux VM: 12 CPUs, 7.6 GiB) |
| Where things run | All inside Docker's network: API (one Node v24.22.2 process, `node:24-alpine`), MongoDB 7, Redis 7, k6 2.3.0, all on this one machine |
| API | `NODE_ENV=production` (JSON request logs), identical code in both modes; only `CACHE_ENABLED` differs |
| Data | Separate `flashsale_bench` database: 1,000 upcoming events (~250-character descriptions) |
| Load | 50 virtual users, no pause between requests, 30 s per run. Each iteration: `GET /api/v1/events?page=1..5` then `GET /api/v1/events/:id` (random one of the 1,000) |
| Procedure | Cold cache, 5 s warm-up (not recorded), then 3 recorded runs per mode. The median of each metric is reported |
| Cache | Cache-aside, TTL 60 s, list pages + event detail; 404s are not cached |

### Results (median of 3 runs)
| Metric | Cache OFF | Cache ON | Change |
|---|---|---|---|
| Throughput | 372 req/s | 2,211 req/s | **5.9x** |
| p50 latency | 128.8 ms | 20.3 ms | 84% lower |
| **p95 latency** | 180.7 ms | 35.5 ms | **80% lower** |
| p99 latency | 213.2 ms | 49.0 ms | 77% lower |
| p95, list page | 181.0 ms | 34.0 ms | 81% lower |
| p95, event detail | 180.3 ms | 37.7 ms | 79% lower |
| Failed requests | 0% | 0% | |

All runs:

| Run | OFF requests | OFF req/s | OFF p95 | ON requests | ON req/s | ON p95 |
|---|---|---|---|---|---|---|
| 1 | 10,744 | 355 | 203.2 ms | 62,992 | 2,093 | 38.3 ms |
| 2 | 11,292 | 372 | 180.7 ms | 66,546 | 2,211 | 35.5 ms |
| 3 | 12,644 | 418 | 155.4 ms | 72,096 | 2,382 | 27.9 ms |

Both modes got slightly faster from run 1 to run 3 (more warm-up), which is why the median is reported.

### Where the time goes
CPU per container, sampled once mid-run with `docker stats` (100% = one full core):

| Container | Cache OFF | Cache ON |
|---|---|---|
| API (Node) | 106% | 102% |
| MongoDB | 59% | 1% |
| Redis | 1% | 11% |
| k6 (load generator) | 26% | 99% |

In both modes the **single Node process is the bottleneck**: JavaScript runs on one thread, and that core is full.
Without the cache, each request costs 2-3 Mongo queries whose results Node must decode and assemble.
With the cache it is one Redis GET, so the same core serves ~6x more requests and MongoDB is almost idle.
The next step for more throughput is more Node processes (Phase 10: 3 API instances behind Nginx).

### First attempt (discarded): through Docker Desktop's port forwarding
The first run had the API and k6 on Windows, talking to MongoDB and Redis in Docker through published ports.
It gave OFF 78 req/s (p95 902 ms) and ON 326 req/s (p95 301 ms). A cache hit should take about 1 ms,
so each layer was measured separately:

| Check | Result |
|---|---|
| Server-side response time (pino `responseTime`), cache ON | p50 74 ms: the time was spent inside the server |
| Redis PING, Windows -> container | p50 13 ms |
| Mongo `findOne`, Windows -> container | p50 18 ms |
| Redis 10 KB GET, container -> container (`redis-benchmark`, 50 clients) | p50 0.26 ms, 84,000 GET/s |

On this machine Docker Desktop's host-to-container forwarding added 13-18 ms to every round trip, so that run
measured the forwarding, not the application. Reading `node_modules` through a Windows folder mount was also slow
(minutes), so the runner copies the code into a Docker volume. The raw first-attempt results are kept in
`benchmarks/results/phase4-hostnet-*.json`.

### Caveats
- One laptop runs everything, including k6 (up to ~1 core). Absolute numbers are machine-specific.
- Closed-loop load (50 users, no think time) measures maximum throughput; latency at this load is mostly
  waiting behind a busy CPU, not the cost of one request.
- Small, indexed dataset. Heavier queries would make the cache gain larger; a lower hit ratio would make it smaller.
- The cache hit ratio was not measured directly (5 list keys and 1,000 detail keys, warmed up first, 60 s TTL).
- Phase 5 later added one Redis `MGET` per list/detail request (live seat counts). These numbers predate that; Phase 11 re-measures.

### Rerun
```bash
docker compose -f docker-compose.dev.yml up -d
pwsh benchmarks/run-cache-bench.ps1        # ~8 minutes (3 modes since Phase 6); raw results in benchmarks/results/
```

### Resume line (measured)
> Added Redis cache-aside to the event read APIs: **5.9x throughput (372 -> 2,211 req/s)** and **80% lower p95 latency (181 -> 35 ms)** at 50 concurrent virtual users (k6, median of 3 runs).

---

## Phase 5: Booking engine, oversell test (500 users, 100 seats)

**Question:** under a real race, does the engine ever sell a seat twice or book a payment twice?

### Setup
| | |
|---|---|
| Machine | Same laptop as Phase 4. API on Windows (`node src/server.js`, one process, development mode), MongoDB 7 (one-member replica set) and Redis 7 in Docker, test script on Windows |
| Event | 100 seats, price 500, sale open |
| Race | 500 logged-in users each `POST /holds` for 1 seat at the same moment (500 keep-alive connections opened beforehand) |
| Payment | Every winner sends `POST /holds/:id/pay` **twice at the same moment with the same `Idempotency-Key`** (a double-click), then retries with that key until it gets 201. 10 winners also try a different key on their paid hold |
| Comparison | The naive version (read the counter, check in Node, `DECRBY`) run first, straight against Redis, with the same 500 "users" |
| Script | `backend/src/scripts/oversellTest.js` (`npm run test:oversell`); raw results in `benchmarks/results/phase5-oversell-run{1,2,3}.json` |

### Results (3 of 3 runs identical on every count)
| | Naive read-check-write | Lua booking engine |
|---|---|---|
| Holds granted for 100 seats | **500** (counter ended at -400) | **100** |
| Rejected as `SOLD_OUT` | 0 | 400 |
| Redis counter after the race | -400 | 0 |
| Bookings in MongoDB | - | 100 (100 seats, 100 distinct holds, 100 distinct users) |
| `event.soldSeats` | - | 100 |
| Double-click round (200 requests) | - | 100 new bookings, 100 `PAYMENT_IN_PROGRESS` (409) |
| Retries with the same key | - | 100 of 100 returned the existing booking (`Idempotent-Replayed: true`) |
| Different key on a paid hold | - | 10 of 10 refused (`HOLD_ALREADY_PAID`) |
| **Oversold / double bookings** | **400 / -** | **0 / 0** |

### What it cost (same runs; not a throughput benchmark)
| Step | Wall-clock, run 1 / 2 / 3 | MongoDB operations |
|---|---|---|
| 500 holds | 3.5 s / 2.7 s / 3.1 s | 5-6 queries (one counter rebuild, one event read), 0 writes |
| 200 pay requests | 14.2 s / 11.9 s / 18.2 s | 100 inserts, 200 queries, **1,874 / 1,675 / 2,200 update attempts** |

The times include Docker Desktop's port forwarding (13-18 ms per database call on this machine, see Phase 4) and the
300 ms mock payment, so they are not throughput numbers. Two findings are real, though:

- **Holds don't touch MongoDB.** 500 concurrent holds cost 5 queries. The sale itself runs on Redis.
- **Payments contend on one hot document.** All 100 payments `$inc` the same event document inside a transaction at the
  same instant. MongoDB aborts a transaction that writes a document another open transaction has already written (a
  write conflict) and the driver retries it with backoff, which is why 100 payments took ~1,900 update attempts
  (~19 per payment) and the pay round took 12-18 s. Outside a transaction, concurrent `$inc`s on one document simply
  queue; inside one, they conflict. This is the price of the all-or-nothing guarantee (D60). A real payment provider's
  latency spreads commits out naturally; further options are a per-event queue for the Mongo write, or taking the
  `soldSeats` update out of the transaction (Booking insert + unique indexes only, with a repair job). Not changed now:
  correctness first, and the hold path, the real flash-sale load, is unaffected.

### Re-run in Phase 10: 3 API instances behind Nginx, everything inside Docker
Same script, run in a container on the production stack (`docker compose run --rm -e API_URL=http://web/api/v1 api1 node src/scripts/oversellTest.js`),
so every request crosses Nginx and lands on api1, api2 or api3 in turn. Now the only thing that can stop an oversell is
Redis atomicity: three separate Node processes race for the same counter. Raw files: `phase5-oversell-docker-3api-run{1,2,3}.json`.

| 3 instances, inside Docker | Run 1 | Run 2 | Run 3 |
|---|---|---|---|
| Holds granted / `SOLD_OUT` | 100 / 400 | 100 / 400 | 100 / 400 |
| 500 concurrent holds answered in | 0.78 s | 1.61 s | 0.74 s |
| MongoDB queries during the hold race | 11 | 10 | 10 |
| 200 double-click payments answered in | 4.0 s | 4.3 s | 3.2 s |
| Transaction attempts for 100 payments (write conflicts) | 1,212 | 1,145 | 1,059 |
| **Oversold / double bookings** | **0 / 0** | **0 / 0** | **0 / 0** |

Without Docker Desktop's port forwarding, holds are ~4x faster than in the Phase 5 table (0.7 s vs 2.7-3.5 s for 500) and the
hot-document contention is lower (~11 attempts per payment instead of ~19), but it doesn't go away: it's inherent to updating one
document in many transactions at once.

**Bug found by this test:** the first series had one `POST /holds` out of 500 answered with **502** by Nginx. Nginx log:
`Connection reset by peer while reading response header from upstream`. Cause: a keep-alive race. Nginx reuses idle connections to
the APIs; Node closes idle connections after 5 s by default; Nginx sent the request on a connection Node was closing at that
moment. Nginx correctly didn't retry it on another instance (a POST may have been executed). Fix: Node's `keepAliveTimeout`
(65 s) is now longer than Nginx's upstream `keepalive_timeout` (30 s), so the proxy always closes first. After the fix: 3 of 3
runs clean, 0 bad-gateway responses, including after an 8 s idle gap that used to trigger it.

### Rerun
```bash
cd backend && npm run dev                      # terminal 1
cd backend && npm run test:oversell            # terminal 2 (LABEL=run4 names the results file)
```

### Resume line (measured)
> Built the booking engine with an atomic Redis Lua hold, idempotent payments and a MongoDB transaction: **500 concurrent users for 100 seats, 100 holds granted, 0 oversold, 0 double bookings**; the naive read-then-write version oversold by 400 in the same test.

---

## Phase 6: Rate limiter overhead (cache ON, limiter OFF vs ON)

**Question:** what does checking every request against the Redis sliding-window limiter cost?

### Setup
Same runner, machine and procedure as Phase 4 (`benchmarks/run-cache-bench.ps1`, now with a third mode), run on 2026-11-11.
The limiter mode sets `RATE_LIMIT_ENABLED=true` with the per-IP read limit raised to 100 million, because k6 is a single IP:
the run measures the limiter's work on every request (one Lua call: trim + count + add on a sorted set), not 429 responses.
Compare only rows from this run with each other; the Phase 4 table above is a different day.

### Results (median of 3 runs, 50 VUs, 30 s)
| Mode | Throughput | p50 | p95 | p99 | Failed |
|---|---|---|---|---|---|
| Cache OFF, limiter OFF | 469 req/s | 106.9 ms | 145.6 ms | 161.0 ms | 0% |
| Cache ON, limiter OFF | 2,212 req/s | 19.4 ms | 42.4 ms | 58.1 ms | 0% |
| **Cache ON, limiter ON** | **1,493 req/s** | 31.2 ms | **51.4 ms** | 72.2 ms | 0% |

All runs (limiter ON): 1,493 / 1,461 / 1,559 req/s, p95 51.4 / 55.3 / 49.9 ms. Raw files: `phase6-ratelimit-run{1,2,3}.json`;
today's cache OFF/ON reruns are in `phase6-rerun-cache-*.json` (the Phase 4 files are untouched).

### Reading it honestly
At saturation the limiter costs **about one third of the throughput (2,212 -> 1,493 req/s) and +9 ms of p95**.
Every request now does two Redis round trips instead of one (limiter, then cache), and the single Node core that was
already at 100% pays for the extra command, response parsing and the headers. At realistic traffic (far below
saturation) the cost per request is the one extra round trip, well under a millisecond inside Docker's network.
Options if it ever mattered: limit only the write routes, or check the limiter and the cache in one pipeline.

### Rerun
```bash
pwsh benchmarks/run-cache-bench.ps1        # ~8 minutes, 3 modes; summary in benchmarks/results/bench-summary.json
```

### Resume line (measured)
> Redis sliding-window rate limiting (per user / per IP, exact `Retry-After`): 50 parallel login attempts -> exactly 5 pass, 45 blocked; measured cost under full load: 2,212 -> 1,493 req/s, p95 42 -> 51 ms.

---

## Phase 11: Production stack, 1 vs 3 API instances behind Nginx, and failover

**Question:** what does horizontal scaling buy on the real deployment (Nginx + cache + rate limiter + live seat counts), and does
the system keep answering when an instance dies under load?

### Setup
| | |
|---|---|
| Stack | `docker-compose.yml` as shipped: Nginx 1.29 -> API instances (Node 24, production mode) -> MongoDB 7 replica set + Redis 7 (AOF). Cache ON, rate limiter ON |
| Changed for the test | Separate `flashsale_bench` database (1,000 events); per-IP read limit raised (k6 is one IP); email worker stopped |
| 1 instance | Nginx upstream = api1 only; api2/api3 stopped |
| 3 instances | Nginx round robin over api1/api2/api3 |
| Load | k6 2.3.0 inside Docker, **100 VUs**, no pause, list page + event detail per iteration (same script as Phase 4), 5 s warm-up, 3 × 30 s, median |
| Machine | Intel i5-13420H (4 performance + 4 efficiency cores, 12 threads), 16 GB; everything (k6, Nginx, APIs, DBs) on this one laptop |
| Script | `benchmarks/run-scale-bench.ps1`; raw results `benchmarks/results/phase11-*.json` |

### Results (median of 3 runs)
| Metric | 1 instance | 3 instances | Change |
|---|---|---|---|
| Throughput | 1,446 req/s | **2,211 req/s** | **1.53x** |
| p50 latency | 64.9 ms | 42.8 ms | 34% lower |
| **p95 latency** | 96.8 ms | **68.2 ms** | **30% lower** |
| p99 latency | 118.5 ms | 86.2 ms | 27% lower |
| Failed requests | 0% | 0% | |

All runs: 1 instance 1,434 / 1,446 / 1,591 req/s (p95 96.8 / 96.9 / 80.5 ms); 3 instances 2,071 / 2,211 / 2,426 req/s (p95 85.9 / 68.2 / 65.5 ms).

### Failover (3 instances, api2 stopped at 10 s and started again at ~22 s, during a 30 s run)
| Requests | Failed | Throughput | p95 | Nginx 5xx |
|---|---|---|---|---|
| 65,454 | **0** | 2,160 req/s | 71.1 ms | 0 |

`docker compose stop` lets api2 finish its in-flight requests (graceful shutdown); new requests to it are refused, Nginx retries
those GETs on api1/api3 (`proxy_next_upstream error`) and stops sending to api2 for 10 s (passive health check). When api2
comes back, Nginx re-resolves its address and uses it again.

### Why 1.5x and not 3x
CPU per container mid-run (`docker stats`, 100% = one core): 1 instance: api1 102%, Nginx 61%, Redis 19%. 3 instances: api1/2/3
**~100% each**, Nginx 123%, Redis 54%, plus k6. Every API is saturated in both cases, so the extra throughput is bounded by the
**laptop**, not the design: k6, Nginx, three Node processes and Redis share 4 performance cores (hyper-threads and efficiency cores
do less work per "100%"), so each request costs an API about twice the CPU time it did alone. Nothing in the app serializes
the instances (they share no memory; Redis was at 54% of a core). On separate machines scaling should be much closer to linear,
but that was **not measured** here, so the measured claim is 1.53x.

Consistency with earlier numbers: 1 instance here (1,446 req/s) matches Phase 6's "cache ON + limiter ON" result (1,493 req/s)
with Nginx and live seat counts added, and the Phase 4/6 cache-only number (2,212 req/s) had neither the limiter nor the proxy.

### Rerun
```bash
docker compose up -d --build
pwsh benchmarks/run-scale-bench.ps1        # ~7 minutes; puts the stack back to normal at the end
```

### Resume line (measured)
> Scaled to 3 stateless API instances behind Nginx: **1.5x throughput (1,446 -> 2,211 req/s) and 30% lower p95 (97 -> 68 ms)** on a single laptop, and **0 failed requests out of 65,454** when an instance was stopped mid-load.
