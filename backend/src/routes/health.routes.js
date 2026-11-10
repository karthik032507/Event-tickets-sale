import { Router } from "express";
import mongoose from "mongoose";
import { redis } from "../config/redis.js";

const router = Router();

// Used by Docker and Nginx: 200 = this instance can serve traffic, 503 = take it out of rotation.
router.get("/", async (req, res) => {
  const mongo = mongoose.connection.readyState === 1 ? "up" : "down";

  let redisStatus = "down";
  try {
    if ((await redis.ping()) === "PONG") redisStatus = "up";
  } catch {
    // Redis unreachable: stays "down"
  }

  const healthy = mongo === "up" && redisStatus === "up";
  res.status(healthy ? 200 : 503).json({
    status: healthy ? "ok" : "degraded",
    mongo,
    redis: redisStatus,
    uptime: Math.round(process.uptime()),
  });
});

export default router;
