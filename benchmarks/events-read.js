// k6 load test: public event reads (list + detail), used for "cache off vs on" (Phase 4, D55).
// Real numbers: run-cache-bench.ps1 (runs everything inside Docker).
// Quick smoke test against the dev server (numbers distorted by Docker Desktop's port forwarding):
//   k6 run -e DURATION=5s -e VUS=5 benchmarks/events-read.js
import http from "k6/http";
import { check } from "k6";

const BASE = `${__ENV.BASE_URL || "http://localhost:5000"}/api/v1`;

export const options = {
  vus: Number(__ENV.VUS || 50), // 50 virtual users, each sending requests back-to-back (no pause)
  duration: __ENV.DURATION || "30s",
  summaryTrendStats: ["avg", "med", "p(95)", "p(99)", "max"],
  thresholds: {
    // Thresholds that always pass: they only make k6 report these tagged groups separately.
    "http_req_duration{type:read}": ["max>=0"],
    "http_req_duration{name:list}": ["max>=0"],
    "http_req_duration{name:detail}": ["max>=0"],
    "http_reqs{type:read}": ["count>=0"],
    // A real check: if more than 1% of requests fail, the run is invalid.
    "http_req_failed{type:read}": ["rate<0.01"],
  },
};

// Runs once before the test: collect every event id, so detail requests spread over many events.
export function setup() {
  const ids = [];
  for (let page = 1; ; page++) {
    const body = http.get(`${BASE}/events?page=${page}&limit=50`, { tags: { name: "setup" } }).json();
    ids.push(...body.events.map((e) => e._id));
    if (page >= body.totalPages) break;
  }
  return { ids };
}

// One iteration = what a visitor does: open a list page, then open one event.
export default function ({ ids }) {
  const page = 1 + Math.floor(Math.random() * 5); // first 5 pages, like real browsing
  const list = http.get(`${BASE}/events?page=${page}`, { tags: { name: "list", type: "read" } });
  const id = ids[Math.floor(Math.random() * ids.length)];
  const detail = http.get(`${BASE}/events/${id}`, { tags: { name: "detail", type: "read" } });
  check(list, { "list is 200": (r) => r.status === 200 });
  check(detail, { "detail is 200": (r) => r.status === 200 });
}

// Print one compact JSON line per run (and save it to OUT), instead of k6's long default summary.
export function handleSummary(data) {
  const v = (name) => (data.metrics[name] || {}).values || {};
  const ms = (x) => Math.round(x * 100) / 100;
  const d = v("http_req_duration{type:read}");
  const row = {
    label: __ENV.LABEL || "run",
    requests: v("http_reqs{type:read}").count,
    rps: Math.round(v("http_reqs{type:read}").rate),
    p50: ms(d.med),
    p95: ms(d["p(95)"]),
    p99: ms(d["p(99)"]),
    listP95: ms(v("http_req_duration{name:list}")["p(95)"]),
    detailP95: ms(v("http_req_duration{name:detail}")["p(95)"]),
    failRate: v("http_req_failed{type:read}").rate,
  };
  const out = { stdout: JSON.stringify(row) + "\n" };
  if (__ENV.OUT) out[__ENV.OUT] = JSON.stringify(row, null, 2);
  return out;
}
