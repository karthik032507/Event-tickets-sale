#Requires -Version 7
# Phase 11 benchmark: the PRODUCTION stack (docker-compose.yml) behind Nginx, 1 API instance vs 3,
# plus a failover run (one instance stopped and restarted mid-test). Everything runs inside Docker.
#
# Uses a separate database (flashsale_bench, 1000 events) and raises the per-IP read limit (k6 is ONE IP),
# so the run measures throughput, not 429s. The cache and the rate limiter both stay ON (production config).
# At the end the stack is put back to normal (demo database, 3 instances, normal limits).
#
# Before running:  docker compose up -d --build      Run from the repo root: pwsh benchmarks/run-scale-bench.ps1
$ErrorActionPreference = "Stop"
$root = Split-Path $PSScriptRoot -Parent
$results = Join-Path $PSScriptRoot "results"
Set-Location $root

$K6_IMAGE = "grafana/k6:2.3.0"
$VUS = 100
$net = "flashsale_default"
$THREE = "server api1:5000 resolve max_fails=3 fail_timeout=10s; server api2:5000 resolve max_fails=3 fail_timeout=10s; server api3:5000 resolve max_fails=3 fail_timeout=10s;"

function Get-Median($values) { $s = @($values | Sort-Object); $s[[math]::Floor($s.Count / 2)] }
function Clear-Cache { docker compose exec -T redis sh -c "redis-cli --scan --pattern 'cache:events:*' | xargs -r redis-cli del; redis-cli --scan --pattern 'rl:*' | xargs -r redis-cli del" | Out-Null }
function Invoke-K6($label, $duration, $outFile) {
  $a = @("run", "--rm", "--network", $net, "-v", "${PSScriptRoot}:/scripts", $K6_IMAGE, "run", "--quiet",
    "-e", "BASE_URL=http://web", "-e", "VUS=$VUS", "-e", "LABEL=$label", "-e", "DURATION=$duration")
  if ($outFile) { $a += @("-e", "OUT=/scripts/results/$outFile") }
  docker @a "/scripts/events-read.js"
}
function Wait-Healthy($services) {
  $deadline = (Get-Date).AddSeconds(120)
  do {
    Start-Sleep 2
    $ok = @($services | Where-Object { (docker compose ps $_ --format "{{.Health}}") -eq "healthy" }).Count -eq $services.Count
  } until ($ok -or (Get-Date) -gt $deadline)
  if (-not $ok) { throw "Not healthy: $services" }
}
function Set-Stack($upstreams) {
  $env:API_UPSTREAMS = $upstreams
  docker compose up -d 2>&1 | Out-Null   # recreates only what changed (web, when the upstream list changes)
}
function Sample-Cpu {
  # Mid-run CPU per container (100% = one full core).
  docker stats --no-stream --format "{{.Name}}={{.CPUPerc}}" | Where-Object { $_ -match "flashsale-|k6" }
}

$cpu = Get-CimInstance Win32_Processor | Select-Object -First 1
$machine = [ordered]@{
  cpu = $cpu.Name.Trim(); logicalCores = $cpu.NumberOfLogicalProcessors
  ramGB = [math]::Round((Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory / 1GB)
  dockerVm = (docker info --format '{{.NCPU}} CPUs, {{.MemTotal}} bytes RAM'); k6 = $K6_IMAGE; vus = $VUS
}
"Machine: $($machine.cpu), $($machine.logicalCores) threads | Docker VM: $($machine.dockerVm) | $VUS VUs"

$rows = @(); $cpuSamples = [ordered]@{}; $failover = $null
try {
  # Benchmark configuration: separate DB, read limit out of the way. Same images, same compose file.
  $env:MONGO_URI = "mongodb://mongo:27017/flashsale_bench?directConnection=true"
  $env:READ_LIMIT_PER_MIN = "100000000"
  docker compose stop worker 2>&1 | Out-Null
  Set-Stack $THREE
  Wait-Healthy @("api1", "api2", "api3", "web")
  docker compose run --rm api1 node src/scripts/seedBench.js 2>&1 | Out-Null
  if ($LASTEXITCODE) { throw "Seeding benchmark data failed" }

  foreach ($mode in "1-instance", "3-instances") {
    if ($mode -eq "1-instance") {
      Set-Stack "server api1:5000 resolve;"
      docker compose stop api2 api3 2>&1 | Out-Null
      Wait-Healthy @("api1", "web")
    } else {
      docker compose start api2 api3 2>&1 | Out-Null
      Set-Stack $THREE
      Wait-Healthy @("api1", "api2", "api3", "web")
    }
    Clear-Cache
    "`n=== $mode ==="
    Invoke-K6 "warmup" "5s" $null | Out-Null
    foreach ($i in 1..3) {
      $file = "phase11-$mode-run$i.json"
      if ($i -eq 2) {
        $job = Start-ThreadJob { Start-Sleep 15; docker stats --no-stream --format "{{.Name}}={{.CPUPerc}}" }
      }
      Invoke-K6 "$mode-run$i" "30s" $file
      if ($i -eq 2) { $cpuSamples[$mode] = @(Receive-Job $job -Wait -AutoRemoveJob | Where-Object { $_ -match "flashsale-|k6" }) }
      $rows += (Get-Content (Join-Path $results $file) -Raw | ConvertFrom-Json) | Add-Member -PassThru mode $mode
    }
  }

  # Failover: 3 instances, api2 stopped at 10 s and started again at 20 s, during a 30 s run.
  "`n=== failover (api2 stopped at 10 s, started at 20 s) ==="
  Clear-Cache
  $chaos = Start-ThreadJob -ArgumentList $root {
    param($dir) Set-Location $dir
    Start-Sleep 10; docker compose stop api2 2>&1 | Out-Null; $stopped = Get-Date
    Start-Sleep 10; docker compose start api2 2>&1 | Out-Null
    "api2 stopped at $($stopped.ToString('HH:mm:ss')), started at $((Get-Date).ToString('HH:mm:ss'))"
  }
  Invoke-K6 "failover" "30s" "phase11-failover.json"
  "    " + (Receive-Job $chaos -Wait -AutoRemoveJob)
  $failover = Get-Content (Join-Path $results "phase11-failover.json") -Raw | ConvertFrom-Json
  $failover | Add-Member nginx502 @(docker compose logs web --since 2m 2>&1 | Select-String '" 50[234] ').Count
}
finally {
  # Back to normal: demo database, 3 instances, normal limits, worker running.
  Remove-Item Env:MONGO_URI, Env:READ_LIMIT_PER_MIN, Env:API_UPSTREAMS -ErrorAction SilentlyContinue
  docker compose start api2 api3 2>&1 | Out-Null
  docker compose up -d 2>&1 | Out-Null
  Clear-Cache
}

"`n=== Median of 3 runs ($VUS VUs, through Nginx) ==="
$summary = foreach ($mode in "1-instance", "3-instances") {
  $r = $rows | Where-Object mode -eq $mode
  [pscustomobject]@{
    mode = $mode; rps = Get-Median $r.rps; p50_ms = Get-Median $r.p50; p95_ms = Get-Median $r.p95; p99_ms = Get-Median $r.p99
    failRate = ($r.failRate | Measure-Object -Maximum).Maximum
  }
}
$summary | Format-Table -AutoSize
"CPU mid-run:"; $cpuSamples.GetEnumerator() | ForEach-Object { "  $($_.Key): $($_.Value -join ', ')" }
"Failover run: $($failover.requests) requests, failRate $($failover.failRate), p95 $($failover.p95) ms, nginx 5xx lines: $($failover.nginx502)"
[ordered]@{ machine = $machine; runs = $rows; median = $summary; cpu = $cpuSamples; failover = $failover } |
  ConvertTo-Json -Depth 6 | Set-Content (Join-Path $results "phase11-summary.json")
"Saved: benchmarks/results/phase11-summary.json"
