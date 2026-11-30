# Deploying for free: Vercel + Render + MongoDB Atlas

A free, shareable deployment of the same code. The full production architecture (3 API instances behind Nginx,
separate worker, Redis with AOF) runs with `docker compose up` on any server; see the README.

```
browser -> Vercel (React app)  --/api/* rewrite-->  Render web service (API + email worker in one process)
                                                         |-> MongoDB Atlas (free M0, replica set)
                                                         |-> Render Key Value (free Redis)
```
Vercel forwards `/api/*` to Render, so the browser sees ONE site: no CORS, and the `sameSite=strict` refresh cookie works.

## 1. MongoDB Atlas (database)
1. cloud.mongodb.com -> **Create** a free **M0** cluster (region close to your Render region, e.g. Mumbai/Singapore).
2. **Database Access** -> add a user with a strong password.
3. **Network Access** -> add `0.0.0.0/0` (Render's free IPs aren't fixed).
4. **Connect -> Drivers** -> copy the `mongodb+srv://...` string, put your password in, and add the database name before `?`:
   `mongodb+srv://USER:PASS@cluster0.xxxxx.mongodb.net/flashsale?retryWrites=true&w=majority`

## 2. Render (Redis + API)
1. render.com -> sign in with GitHub.
2. **New -> Key Value** (Redis): free plan, same region, **Maxmemory policy: `noeviction`** (seat counters must never be dropped).
   Copy its **Internal Key Value URL** (`redis://red-...:6379`).
3. **New -> Web Service** -> pick the GitHub repo:
   - Root directory: `backend` · Runtime: Node · Build: `npm ci --omit=dev` · Start: `node src/server.js`
   - Instance type: Free · Health check path: `/health`
   - Environment variables:

   | Key | Value |
   |---|---|
   | `NODE_ENV` | `production` |
   | `MONGO_URI` | the Atlas string from step 1 |
   | `REDIS_URL` | the internal Key Value URL |
   | `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET` | two different long random strings (`openssl rand -base64 48`) |
   | `CLIENT_ORIGIN` | your Vercel URL, e.g. `https://flash-sale-tickets.vercel.app` (fill in after step 3) |
   | `COOKIE_SECURE` | `true` |
   | `TRUST_PROXY` | `true` |
   | `RUN_WORKER_IN_API` | `true` (free plan has no background workers) |

   (`PORT` is set by Render automatically.)
4. Deploy. When it's live, `https://YOUR-NAME.onrender.com/health` returns `{"status":"ok",...}`.

## 3. Vercel (frontend)
1. In `frontend/vercel.json`, replace `REPLACE-WITH-YOUR-RENDER-NAME` with your Render service name; commit and push.
2. vercel.com -> **Add New Project** -> import the repo -> **Root directory: `frontend`** (Vite is detected: build `npm run build`, output `dist`).
3. Deploy, copy the URL, and put it in Render's `CLIENT_ORIGIN` (Render redeploys).

## 4. Seed the admin and demo events (from your laptop, once)
With the dev containers running (`docker compose -f docker-compose.dev.yml up -d`, the seed clears a local cache), in `backend/`:
```powershell
$env:MONGO_URI = "mongodb+srv://USER:PASS@cluster0.xxxxx.mongodb.net/flashsale?retryWrites=true&w=majority"
$env:ADMIN_EMAIL = "you@example.com"; $env:ADMIN_PASSWORD = "a-strong-password"
npm run seed:admin
npm run seed:events
Remove-Item Env:MONGO_URI, Env:ADMIN_EMAIL, Env:ADMIN_PASSWORD
```
Open your Vercel URL: events appear, sign up, book with test card `4242 4242 4242 4242`.

## Good to know
- **Cold start:** free Render services sleep after 15 minutes without traffic; the first request then takes ~50 s.
  Open the site a minute before showing it to someone.
- **Free Key Value has no persistence:** a restart wipes holds and counters; counters rebuild from MongoDB on the next booking (by design).
- **Rate limits by IP** see Vercel's edge servers, not each visitor (requests arrive through the rewrite). Per-user limits (holds, pay) are unaffected.
- Emails go to Ethereal (fake inbox, preview links in Render's logs) unless you set the `SMTP_*` variables.
