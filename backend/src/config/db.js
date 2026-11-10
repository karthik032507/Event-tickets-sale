import mongoose from "mongoose";
import { env } from "./env.js";
import { logger } from "../utils/logger.js";

// Connection drops while running: Mongoose reconnects by itself, we only log it.
mongoose.connection.on("disconnected", () => logger.warn("MongoDB disconnected"));
mongoose.connection.on("reconnected", () => logger.info("MongoDB reconnected"));
mongoose.connection.on("error", (err) => logger.error({ err }, "MongoDB error"));

export async function connectDB() {
  try {
    await mongoose.connect(env.MONGO_URI);
    logger.info({ db: mongoose.connection.name }, "MongoDB connected");
  } catch (err) {
    // Unreachable at startup: fail fast, Docker's restart policy will retry (D22).
    logger.fatal({ err }, "MongoDB connection failed, exiting");
    process.exit(1);
  }
}

export async function disconnectDB() {
  await mongoose.connection.close();
  logger.info("MongoDB connection closed");
}
