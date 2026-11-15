// D90: scripted walkthrough of every user flow in a real browser (the installed Microsoft Edge, driven by
// playwright-core: no browser download, no test framework). Each step checks what is on screen and saves a
// screenshot to docs/screenshots/. Not part of the app; run it against a running stack:
//
//   cd frontend && node scripts/walkthrough.mjs
//   BASE_URL         site to test (default http://localhost:5173, the Vite dev server)
//   REDIS_CONTAINER  Docker container of that stack's Redis (default flashsale-redis); used once, to make
//                    one reservation expire in seconds instead of 5 minutes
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
      readFileSync(envFile, "utf8").split(/\r?\n/).filter((l) => /^[A-Z_]+=/.test(l))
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
const shot = (page, file, fullPage = true) => page.screenshot({ path: fileURLToPath(new URL(file, SHOTS)), fullPage });

async function apiCall(path, { method = "GET", body, token } = {}) {
  const res = await fetch(`${BASE}/api/v1${path}`, {
    method,
    headers: { "Content-Type": "application/json", ...(token && { Authorization: `Bearer ${token}` }) },
    body: body && JSON.stringify(body),
  });
  return res.status === 204 ? null : res.json();
}
async function fillCard(page, number) {
  await page.getByLabel("Card number").fill(number);
}
async function logout(page) {
  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("button", { name: "Log out" }).click();
  await page.getByRole("link", { name: "Log in" }).waitFor();
}
async function login(page, email, password) {
  await page.goto(`${BASE}/login`);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.getByRole("button", { name: "Account menu" }).waitFor();
}

const browser = await chromium.launch({ channel: "msedge", headless: true });
const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
const run = Date.now().toString(36);
const userEmail = `priya-${run}@walkthrough.test`;
const { accessToken: admin } = await apiCall("/auth/login", { method: "POST", body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD } });
const upcoming = (await apiCall("/events?limit=50")).events;
const open = upcoming.filter((e) => new Date(e.saleStartsAt) <= Date.now() && e.seatsLeft > 4);
const [first, second] = open;
const comingSoon = upcoming.find((e) => new Date(e.saleStartsAt) > Date.now());
let soldOut;

await check("home: trending hero, category chips, event grid", async () => {
  await page.goto(BASE);
  await page.getByText("Trending now").waitFor();
  await page.getByRole("heading", { name: "Discover events" }).waitFor();
  await page.getByText(first.title).first().waitFor();
  await page.waitForTimeout(600); // let the entrance animation finish
  await shot(page, "01-home.png");
});

await check("search and category filter", async () => {
  await page.getByLabel("Search events").fill(second.title);
  await page.getByText(/^1 event$/).waitFor();
  await page.getByLabel("Search events").fill("");
  await page.getByRole("button", { name: /Comedy/ }).click();
  await page.waitForFunction(() => !document.body.innerText.includes("Trending now"));
  await page.getByText(/events?$/).first().waitFor();
  await page.waitForTimeout(600);
  await shot(page, "02-filter.png", false);
  await page.getByRole("button", { name: "All", exact: true }).click();
});

await check("sign up logs you in", async () => {
  await page.getByRole("link", { name: "Sign up" }).click();
  await page.getByLabel("Full name").fill("Priya Sharma");
  await page.getByLabel("Email").fill(userEmail);
  await page.getByLabel("Password").fill("Walkthrough#2026");
  await shot(page, "03-signup.png", false);
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByRole("button", { name: "Account menu" }).waitFor();
});

await check("session survives a reload (refresh cookie, token only in memory)", async () => {
  await page.reload();
  await page.getByRole("button", { name: "Account menu" }).waitFor();
});

await check("event page: stepper to 2 tickets, 'Book now' shows the total", async () => {
  await page.goto(`${BASE}/events/${first._id}`);
  await page.getByRole("heading", { name: first.title, level: 1 }).waitFor();
  await page.getByRole("button", { name: "More tickets" }).first().click();
  await page.getByRole("button", { name: new RegExp(`Book now · ₹${(2 * first.price).toLocaleString("en-IN")}`) }).first().waitFor();
  await shot(page, "04-event.png");
});

await check("book now -> payment page with a 5-minute timer and steps", async () => {
  await page.getByRole("button", { name: /Book now/ }).first().click();
  await page.getByRole("heading", { name: "Payment" }).waitFor();
  await page.getByText("2 tickets reserved for you").waitFor();
  await page.getByText(/^4:5\d$/).waitFor();
  await shot(page, "05-checkout.png");
});

await check("test card 4000 0000 0000 0002 is declined; tickets stay reserved", async () => {
  await fillCard(page, "4000 0000 0000 0002");
  await page.getByRole("button", { name: /Pay ₹/ }).click();
  await page.getByText("Your card was declined").waitFor();
  await page.getByText("2 tickets reserved for you").waitFor();
  await shot(page, "06-declined.png");
});

await check("test card 4242 pays -> e-ticket with a QR code", async () => {
  await fillCard(page, "4242 4242 4242 4242");
  await page.getByRole("button", { name: /Pay ₹/ }).click();
  await page.getByText("You're going!").waitFor();
  await page.getByRole("img", { name: /QR code for booking/ }).waitFor();
  await page.waitForTimeout(500);
  await shot(page, "07-ticket.png");
});

await check("my tickets: the ticket, and the worker marks the email sent", async () => {
  await page.getByRole("button", { name: "View my tickets" }).click();
  await page.getByRole("heading", { name: "My tickets" }).waitFor();
  await page.getByText(first.title).first().waitFor();
  await page.getByText("Emailed").waitFor({ timeout: 20_000 }); // the page refetches until the email is out
  await shot(page, "08-my-tickets.png");
});

await check("sold out: no booking possible", async () => {
  soldOut = (await apiCall("/events", {
    method: "POST",
    token: admin,
    body: { title: "Rooftop Jazz Night", category: "music", venue: "Skyline Terrace, Pune", eventDate: new Date(Date.now() + 6 * 864e5).toISOString(), totalSeats: 1, price: 1200 },
  })).event;
  const held = await apiCall("/holds", { method: "POST", token: admin, body: { eventId: soldOut._id, quantity: 1 } });
  if (!held?.hold) throw new Error(`setup hold failed: ${JSON.stringify(held)}`);
  soldOut.holdId = held.hold.id;
  await page.goto(`${BASE}/events/${soldOut._id}`);
  await page.getByRole("button", { name: "Sold out" }).first().waitFor();
  await shot(page, "09-sold-out.png", false);
});

await check("coming soon: live countdown to when bookings open", async () => {
  if (!comingSoon) throw new Error("no pre-sale event in the data (run seed:events)");
  await page.goto(`${BASE}/events/${comingSoon._id}`);
  await page.getByRole("button", { name: /Sale opens in/ }).first().waitFor();
  await shot(page, "10-coming-soon.png", false);
});

await check("booking again while a reservation is open -> 'continue to payment'", async () => {
  await page.goto(`${BASE}/events/${second._id}`);
  await page.getByRole("button", { name: /Book now/ }).first().click();
  await page.getByRole("heading", { name: "Payment" }).waitFor();
  await page.goto(`${BASE}/events/${second._id}`);
  await page.getByRole("button", { name: /Book now/ }).first().click();
  await page.getByText("You already have tickets reserved").waitFor();
  await shot(page, "11-already-reserved.png", false);
  await page.getByRole("button", { name: /Continue to payment/ }).first().click();
  await page.getByRole("heading", { name: "Payment" }).waitFor();
});

await check("reservation runs out -> time's up, tickets released", async () => {
  // Fast-forward: this one reservation now ends in 4 s (the sweeper releases it as usual).
  const holdId = page.url().split("/").pop();
  const at = String(Date.now() + 4000);
  execFileSync("docker", ["exec", REDIS, "redis-cli", "HSET", `hold:${holdId}`, "expiresAt", at]);
  execFileSync("docker", ["exec", REDIS, "redis-cli", "ZADD", "holds:expiring", "XX", at, holdId]);
  await page.reload();
  await page.getByRole("heading", { name: "Time's up" }).waitFor({ timeout: 15_000 });
  await shot(page, "12-expired.png", false);
});

await check("mobile: sticky booking bar", async () => {
  const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  await phone.goto(`${BASE}/events/${first._id}`);
  await phone.getByRole("heading", { name: first.title, level: 1 }).waitFor();
  await phone.waitForTimeout(400);
  await phone.screenshot({ path: fileURLToPath(new URL("13-mobile.png", SHOTS)) });
  await phone.close();
});

await check("organizer: revenue, live sales, attendees, event form preview", async () => {
  await logout(page);
  await login(page, ADMIN_EMAIL, ADMIN_PASSWORD);
  await page.goto(`${BASE}/organizer`);
  await page.getByRole("heading", { name: "Organizer dashboard" }).waitFor();
  await page.getByText("Revenue").waitFor();
  await page.getByText(first.title).first().waitFor();
  await shot(page, "14-organizer.png");
  await page.goto(`${BASE}/organizer/events/${first._id}/bookings`);
  await page.getByText(userEmail).waitFor();
  await shot(page, "15-attendees.png", false);
  await page.goto(`${BASE}/organizer/new`);
  await page.getByLabel("Title").fill("Sunset Sessions Vol. 3");
  await page.getByRole("button", { name: /Festivals/ }).click();
  await shot(page, "16-create-event.png", false);
});

await check("too many logins -> 429 with a live 'try again in N s'", async () => {
  await logout(page);
  await page.goto(`${BASE}/login`);
  for (let i = 0; i < 6; i++) {
    await page.getByLabel("Email").fill(`nobody-${run}@walkthrough.test`);
    await page.getByLabel("Password").fill("wrong-password");
    await page.getByRole("button", { name: "Log in" }).click();
    await page.getByRole("alert").waitFor();
    if (await page.getByText("Too many attempts").count()) break;
  }
  await page.getByText(/Too many attempts\. Try again in \d+ seconds/).waitFor();
  await shot(page, "17-rate-limited.png", false);
});

// Tidy up the demo event: release the admin's reservation, then delete it (no bookings, so it's allowed).
if (soldOut) {
  await apiCall(`/holds/${soldOut.holdId}`, { method: "DELETE", token: admin });
  await apiCall(`/events/${soldOut._id}`, { method: "DELETE", token: admin });
}
await browser.close();
console.log(`\n${results.filter((r) => r.startsWith("PASS")).length} of ${results.length} steps passed`);
process.exitCode = results.every((r) => r.startsWith("PASS")) ? 0 : 1;
