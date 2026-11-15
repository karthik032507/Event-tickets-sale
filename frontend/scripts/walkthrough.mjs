// D90: scripted walkthrough of every user flow in a real browser (the installed Microsoft Edge, driven by
// playwright-core: no browser download, no test framework). Each step checks what is on screen and saves a
// screenshot to docs/screenshots/. Not part of the app; run it against a running stack:
//
//   cd frontend && node scripts/walkthrough.mjs
//   BASE_URL   site to test (default http://localhost:5173, the Vite dev server)
//   REDIS_CONTAINER  Docker container of that stack's Redis (default flashsale-redis); used once, to make
//                    one hold expire in seconds instead of 5 minutes
// The admin login is read from backend/.env (or ADMIN_EMAIL / ADMIN_PASSWORD) and never printed.
import { existsSync, readFileSync, mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const BASE = process.env.BASE_URL ?? "http://localhost:5173";
const REDIS = process.env.REDIS_CONTAINER ?? "flashsale-redis";
const SHOTS = new URL("../../docs/screenshots/", import.meta.url);
mkdirSync(SHOTS, { recursive: true });

const envFile = new URL("../../backend/.env", import.meta.url);
const fileEnv = existsSync(envFile)
  ? Object.fromEntries(
      readFileSync(envFile, "utf8")
        .split(/\r?\n/)
        .filter((l) => /^[A-Z_]+=/.test(l))
        .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim()]),
    )
  : {};
const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? fileEnv.ADMIN_EMAIL;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? fileEnv.ADMIN_PASSWORD;

let step = 0;
const results = [];
async function check(name, fn) {
  step++;
  try {
    await fn();
    results.push(`PASS  ${String(step).padStart(2)}. ${name}`);
  } catch (err) {
    results.push(`FAIL  ${String(step).padStart(2)}. ${name}: ${err.message.split("\n")[0]}`);
  }
  console.log(results.at(-1));
}
const shot = (page, file) => page.screenshot({ path: fileURLToPath(new URL(file, SHOTS)), fullPage: true });

async function apiCall(path, { method = "GET", body, token } = {}) {
  const res = await fetch(`${BASE}/api/v1${path}`, {
    method,
    headers: { "Content-Type": "application/json", ...(token && { Authorization: `Bearer ${token}` }) },
    body: body && JSON.stringify(body),
  });
  return res.status === 204 ? null : res.json();
}

const browser = await chromium.launch({ channel: "msedge", headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 820 } });
const run = Date.now().toString(36);
const userEmail = `priya-${run}@walkthrough.test`;
const { accessToken: admin } = await apiCall("/auth/login", { method: "POST", body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD } });
const [first, second] = (await apiCall("/events?limit=2")).events;
let soldOut;

await check("events list shows upcoming events with live seat badges", async () => {
  await page.goto(BASE);
  await page.getByRole("heading", { name: "Events" }).waitFor();
  await page.getByText(first.title).waitFor();
  await page.getByText(/seats left/).first().waitFor();
  await shot(page, "01-events.png");
});

await check("sign up logs you in", async () => {
  await page.getByRole("link", { name: "Sign up" }).click();
  await page.getByLabel("Name").fill("Priya Sharma");
  await page.getByLabel("Email").fill(userEmail);
  await page.getByLabel("Password").fill("Walkthrough#2026");
  await page.getByRole("button", { name: "Sign up" }).click();
  await page.getByRole("link", { name: "My bookings" }).waitFor();
});

await check("session survives a page reload (refresh cookie, token only in memory)", async () => {
  await page.reload();
  await page.getByRole("link", { name: "My bookings" }).waitFor();
});

await check("event page: price, live seats, choose 2 seats", async () => {
  await page.getByText(first.title).click();
  await page.getByRole("heading", { name: first.title }).waitFor();
  await page.getByLabel("Seats").selectOption("2");
  await shot(page, "02-event.png");
});

await check("hold -> checkout with a 5-minute, server-anchored countdown", async () => {
  await page.getByRole("button", { name: /Hold 2 seat/ }).click();
  await page.getByRole("heading", { name: "Checkout" }).waitFor();
  await page.getByText(/^4:5\d$/).waitFor();
  await page.getByText(first.title).first().waitFor();
  await shot(page, "03-checkout.png");
});

await check("declined card: friendly error, seats still held", async () => {
  await page.getByLabel("Demo: simulate a declined card").check();
  await page.getByRole("button", { name: /^Pay/ }).click();
  await page.getByText("Your payment was declined").waitFor();
  await page.getByText("Your seats are held for").waitFor();
  await shot(page, "04-declined.png");
});

await check("pay -> booking confirmed", async () => {
  await page.getByLabel("Demo: simulate a declined card").uncheck();
  await page.getByRole("button", { name: /^Pay/ }).click();
  await page.getByText("You're going!").waitFor();
  await shot(page, "05-booked.png");
});

await check("my bookings lists it; the worker marks the email sent", async () => {
  await page.getByRole("button", { name: "View my bookings" }).click();
  await page.getByRole("heading", { name: "My bookings" }).waitFor();
  await page.getByText("2 ticket(s)").waitFor();
  for (let i = 0; i < 20 && !(await page.getByText("Email sent").count()); i++) {
    await page.waitForTimeout(1000);
    await page.reload();
  }
  await page.getByText("Email sent").waitFor({ timeout: 2000 });
  await shot(page, "06-my-bookings.png");
});

await check("sold-out event: no booking button", async () => {
  // A 1-seat event whose only seat the admin holds right now.
  soldOut = (await apiCall("/events", {
    method: "POST",
    token: admin,
    body: { title: "Rooftop Jazz Night", venue: "Skyline Terrace, Pune", eventDate: new Date(Date.now() + 6 * 864e5).toISOString(), totalSeats: 1, price: 1200 },
  })).event;
  const held = await apiCall("/holds", { method: "POST", token: admin, body: { eventId: soldOut._id, quantity: 1 } });
  if (!held?.hold) throw new Error(`setup hold failed: ${JSON.stringify(held)}`);
  soldOut.holdId = held.hold.id;
  await page.goto(`${BASE}/events/${soldOut._id}`);
  await page.getByText("Sold out right now").first().waitFor();
  await shot(page, "07-sold-out.png");
});

await check("hold expires in front of you, the seat comes back", async () => {
  await page.goto(`${BASE}/events/${second._id}`);
  await page.getByRole("button", { name: /Hold 1 seat/ }).click();
  await page.getByText("Your seats are held for").waitFor();
  // Fast-forward: this one hold now ends in 4 s (the sweeper releases it as usual).
  const holdId = page.url().split("/").pop();
  execFileSync("docker", ["exec", REDIS, "redis-cli", "HSET", `hold:${holdId}`, "expiresAt", String(Date.now() + 4000)]);
  execFileSync("docker", ["exec", REDIS, "redis-cli", "ZADD", "holds:expiring", "XX", String(Date.now() + 4000), holdId]);
  await page.reload();
  await page.getByText("Time's up").waitFor({ timeout: 15_000 });
  await page.getByRole("button", { name: "Try again" }).waitFor();
  await shot(page, "08-expired.png");
});

await check("organizer dashboard: sold vs live seats, bookings per event", async () => {
  await page.getByRole("button", { name: "Log out" }).click();
  await page.getByRole("link", { name: "Log in" }).click();
  await page.getByLabel("Email").fill(ADMIN_EMAIL);
  await page.getByLabel("Password").fill(ADMIN_PASSWORD);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.getByRole("link", { name: "Organizer" }).click();
  await page.getByRole("heading", { name: "My events" }).waitFor();
  await page.getByRole("row", { name: first.title }).waitFor();
  await shot(page, "09-organizer.png");
  await page.getByRole("row", { name: first.title }).getByRole("link", { name: "Bookings" }).click();
  await page.getByText(userEmail).waitFor();
  await shot(page, "10-event-bookings.png");
});

await check("too many logins -> 429 with a live 'try again in N s' countdown", async () => {
  await page.getByRole("button", { name: "Log out" }).click();
  await page.getByRole("link", { name: "Log in" }).click();
  for (let i = 0; i < 6; i++) {
    await page.getByLabel("Email").fill(`nobody-${run}@walkthrough.test`);
    await page.getByLabel("Password").fill("wrong-password");
    await page.getByRole("button", { name: "Log in" }).click();
    await page.getByRole("alert").waitFor();
    if (await page.getByText("Too many attempts").count()) break;
  }
  await page.getByText(/Too many attempts\. Try again in \d+ seconds/).waitFor();
  await shot(page, "11-rate-limited.png");
});

// Tidy up the demo event: release the admin's hold, then delete it (no bookings, so it's allowed).
if (soldOut) {
  await apiCall(`/holds/${soldOut.holdId}`, { method: "DELETE", token: admin });
  await apiCall(`/events/${soldOut._id}`, { method: "DELETE", token: admin });
}
await browser.close();
console.log(`\n${results.filter((r) => r.startsWith("PASS")).length} of ${results.length} steps passed`);
process.exitCode = results.every((r) => r.startsWith("PASS")) ? 0 : 1;
