import "dotenv/config";
import { hostname } from "node:os";
import { z } from "zod";

const port = z.coerce.number().int().min(1).max(65535);

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]),
  PORT: port,
  MONGO_URI: z
    .string()
    .regex(/^mongodb(\+srv)?:\/\//, "must start with mongodb:// or mongodb+srv://"),
  REDIS_HOST: z.string().min(1).default("127.0.0.1"),
  REDIS_PORT: port.default(6379),
  REDIS_URL: z.string().regex(/^rediss?:\/\//, "must start with redis:// or rediss://").optional(), // overrides HOST/PORT
  // Free hosting has no separate worker process: true = run the email worker inside the API (D112).
  RUN_WORKER_IN_API: z.stringbool().default(false),
  CLIENT_ORIGIN: z.url(),
  JWT_ACCESS_SECRET: z.string().min(32),
  JWT_REFRESH_SECRET: z.string().min(32),
  COOKIE_SECURE: z.stringbool(),
  // D53: flip to false to measure the app without the cache (same code, fair benchmark).
  CACHE_ENABLED: z.stringbool().default(true),
  // D11: seats are held for 5 minutes. Only tests set it lower (e.g. 8) to see expiry quickly.
  HOLD_TTL_SECONDS: z.coerce.number().int().min(5).default(300),
  // D73: flip to false to measure the limiter's overhead.
  RATE_LIMIT_ENABLED: z.stringbool().default(true),
  // Public read limit per IP per minute. The benchmark (one IP = k6) raises it to measure only the limiter's cost.
  READ_LIMIT_PER_MIN: z.coerce.number().int().min(1).default(120),
  // D69: true only behind Nginx (Phase 10), so req.ip comes from X-Forwarded-For. Never on a directly exposed server.
  TRUST_PROXY: z.stringbool().default(false),
  // D79: email. No SMTP_HOST in development = Ethereal, a fake SMTP inbox (every email gets a preview link).
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().default(587),
  SMTP_SECURE: z.stringbool().default(false), // true = TLS from the start (port 465)
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  MAIL_FROM: z.string().default("Flash Sale Tickets <no-reply@flashsale.dev>"),
  // Which API instance this is (api1/api2/api3 behind Nginx). Shown in logs and the X-Served-By header.
  INSTANCE_ID: z.string().default(hostname()),
});

const result = envSchema.safeParse(process.env);

if (!result.success) {
  // Plain console.error here: the logger itself depends on this file.
  // Only names and messages are printed, never the values (they may be secrets).
  console.error("Invalid environment configuration:");
  for (const issue of result.error.issues) {
    console.error(`  - ${issue.path.join(".")}: ${issue.message}`);
  }
  process.exit(1);
}

export const env = result.data;
