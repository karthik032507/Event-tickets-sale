#Requires -Version 7
# Phase 4 benchmark (D55): public event reads with the cache OFF vs ON.
# Same code both times; only CACHE_ENABLED changes (D53).
#
# Everything runs INSIDE Docker (API, k6, MongoDB, Redis), like on a Linux server.
# Why: on this Windows machine, crossing from the host into Docker is slow in both directions
# (measured: 13-18 ms per network round trip vs 0.26 ms container-to-container, and minutes to read
# node_modules through a folder mount). Benchmarking across that boundary measures Docker Desktop,
# not the app (see BENCHMARKS.md, "First attempt").
#
# Before running:  docker compose -f docker-compose.dev.yml up -d
# Run from the repo root:  pwsh benchmarks/run-cache-bench.ps1
$ErrorActionPreference = "Stop"
$root = Split-Path $PSScriptRoot -Parent
$backend = Join-Path $root "backend"
$results = Join-Path $PSScriptRoot "results"
New-Item -ItemType Directory -Force $results | Out-Null

$NODE_IMAGE = "node:24-alpine"
$K6_IMAGE = "grafana/k6:2.3.0"
$API = "flashsale-bench-api"
$APP_VOLUME = "flashsale-bench-app"   # holds a copy of backend/src + production node_modules
$net = docker inspect flashsale-redis --format '{{range $k, $v := .NetworkSettings.Networks}}{{$k}}{{end}}'
if (-not $net) { throw "Start Redis and Mongo first: docker compose -f docker-compose.dev.yml up -d" }

# Benchmark-only settings. backend/.env is NOT used: the bench API never sees your real secrets.
$secret = { [Convert]::ToBase64String([Security.Cryptography.RandomNumberGenerator]::GetBytes(36)) }
$common = @(
  "--network", $net, "-v", "${APP_VOLUME}:/app:ro", "-w", "/app",
  "-e", "NODE_ENV=production",                              # JSON logs, like a real deployment
  "-e", "PORT=5000",
  "-e", "MONGO_URI=mongodb://mongo:27017/flashsale_bench?directConnection=true",  # separate DB: your demo data is untouched
  "-e", "REDIS_HOST=redis", "-e", "REDIS_PORT=6379",        # Compose service names, not localhost
  "-e", "CLIENT_ORIGIN=http://localhost:5173",
  "-e", "JWT_ACCESS_SECRET=$(& $secret)", "-e", "JWT_REFRESH_SECRET=$(& $secret)",  # throwaway, auth isn't benchmarked
  "-e", "COOKIE_SECURE=false"
)

function Clear-EventCache { docker exec flashsale-redis sh -c "redis-cli --scan --pattern 'cache:events:*' | xargs -r redis-cli del" | Out-Null }
function Get-Median($values) { $s = @($values | Sort-Object); $s[[math]::Floor($s.Count / 2)] }
function Invoke-K6($label, $duration, $outFile) {
  $a = @("run", "--rm", "--network", $net, "-v", "${PSScriptRoot}:/scripts", $K6_IMAGE, "run", "--quiet",
    "-e", "BASE_URL=http://${API}:5000", "-e", "LABEL=$label", "-e", "DURATION=$duration")
  if ($outFile) { $a += @("-e", "OUT=/scripts/results/$outFile") }
  docker @a "/scripts/events-read.js"
}

# Record the setup, so the numbers can be judged fairly.
$cpu = Get-CimInstance Win32_Processor | Select-Object -First 1
$machine = [ordered]@{
  cpu = $cpu.Name.Trim(); logicalCores = $cpu.NumberOfLogicalProcessors
  ramGB = [math]::Round((Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory / 1GB)
  dockerVm = (docker info --format '{{.NCPU}} CPUs, {{.MemTotal}} bytes RAM')
  node = (docker run --rm $NODE_IMAGE node -v); k6 = $K6_IMAGE; mongo = "mongo:7"; redis = "redis:7-alpine"
}
"Machine: $($machine.cpu), $($machine.logicalCores) threads, $($machine.ramGB) GB | Docker VM: $($machine.dockerVm) | node $($machine.node) | $K6_IMAGE"

# 1. Copy the CURRENT code into the volume and install production dependencies there (Linux disk = fast).
"Preparing app volume (copy src, npm ci)..."
docker run --rm -v "${backend}:/src:ro" -v "${APP_VOLUME}:/app" -w /app $NODE_IMAGE sh -c `
  "rm -rf /app/src && cp -r /src/src /src/package.json /src/package-lock.json /app/ && npm ci --omit=dev --no-audit --no-fund --loglevel=error" | Out-Null
if ($LASTEXITCODE) { throw "Preparing the app volume failed" }

$rows = @()
try {
  # 2. Fresh benchmark data: 1000 events in flashsale_bench, cold cache.
  docker run --rm @common $NODE_IMAGE node src/scripts/seedBench.js | Out-Null
  if ($LASTEXITCODE) { throw "Seeding benchmark data failed" }

  # Modes: cache off / cache on (Phase 4), and cache on + rate limiter on (Phase 6 overhead, D73).
  # k6 is one IP, so the per-IP read limit is raised: we measure the limiter's cost, not 429s.
  $modes = @{
    "off"   = @("-e", "CACHE_ENABLED=false", "-e", "RATE_LIMIT_ENABLED=false")
    "on"    = @("-e", "CACHE_ENABLED=true", "-e", "RATE_LIMIT_ENABLED=false")
    "on-rl" = @("-e", "CACHE_ENABLED=true", "-e", "RATE_LIMIT_ENABLED=true", "-e", "READ_LIMIT_PER_MIN=100000000")
  }
  foreach ($mode in "off", "on", "on-rl") {
    Clear-EventCache
    docker stop $API 2>$null | Out-Null   # leftover from an interrupted run (--rm deletes it once stopped)
    docker run -d --rm --name $API @common @($modes[$mode]) $NODE_IMAGE node src/server.js | Out-Null

    $deadline = (Get-Date).AddSeconds(60); $ok = $false
    do {
      Start-Sleep -Milliseconds 500
      docker exec $API wget -qO- http://127.0.0.1:5000/health 2>$null | Out-Null
      $ok = $LASTEXITCODE -eq 0
    } until ($ok -or (Get-Date) -gt $deadline)
    if (-not $ok) { docker logs --tail 20 $API; throw "API did not become healthy" }

    "`n=== cache $($mode.ToUpper()) ==="
    # Warm-up (not recorded): lets Node's JIT compiler optimize the hot code and, in ON mode, fills the cache.
    Invoke-K6 "warmup" "5s" $null | Out-Null
    foreach ($i in 1..3) {
      $file = if ($mode -eq "on-rl") { "phase6-ratelimit-run$i.json" } else { "phase4-cache-$mode-run$i.json" }
      Invoke-K6 "cache-$mode-run$i" "30s" $file
      if ($LASTEXITCODE) { Write-Warning "k6 exit code $LASTEXITCODE (a threshold failed: too many errors?)" }
      $rows += (Get-Content (Join-Path $results $file) -Raw | ConvertFrom-Json) | Add-Member -PassThru mode $mode
    }
    docker stop $API | Out-Null
  }
}
finally {
  docker stop $API 2>$null | Out-Null
  Clear-EventCache   # so your dev server never serves benchmark events from the cache
  docker exec flashsale-redis sh -c "redis-cli --scan --pattern 'rl:*' | xargs -r redis-cli del" | Out-Null
}

"`n=== Median of 3 runs ==="
$summary = foreach ($mode in "off", "on", "on-rl") {
  $r = $rows | Where-Object mode -eq $mode
  [pscustomobject]@{
    cache = $mode; rps = Get-Median $r.rps; p50_ms = Get-Median $r.p50; p95_ms = Get-Median $r.p95; p99_ms = Get-Median $r.p99
    list_p95_ms = Get-Median $r.listP95; detail_p95_ms = Get-Median $r.detailP95; failRate = ($r.failRate | Measure-Object -Maximum).Maximum
  }
}
$summary | Format-Table -AutoSize
[ordered]@{ machine = $machine; runs = $rows; median = $summary } | ConvertTo-Json -Depth 5 |
  Set-Content (Join-Path $results "bench-summary.json")
"Saved: benchmarks/results/bench-summary.json"
