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

### Rerun
```bash
docker compose -f docker-compose.dev.yml up -d
pwsh benchmarks/run-cache-bench.ps1        # ~5 minutes; raw results in benchmarks/results/phase4-*.json
```

### Resume line (measured)
> Added Redis cache-aside to the event read APIs: **5.9x throughput (372 -> 2,211 req/s)** and **80% lower p95 latency (181 -> 35 ms)** at 50 concurrent virtual users (k6, median of 3 runs).
