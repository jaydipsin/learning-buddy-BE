import express, { Request, Response, NextFunction } from "express";
import { createServer } from "node:http";
import { attachBlitz } from "./realtime/blitz.socket.js";
import cors from "cors";
import dotenv from "dotenv";
import cookieParser from "cookie-parser";
import passport from "./config/passport.js";
import { limiter } from "./middlewares/limiter.js";

// Note: If your tsconfig uses "moduleResolution": "nodenext",
// keeping the .js extension here is actually correct and required by Node!
import { startAttemptCoach } from "./services/attempt-coach.js";
import { startInventoryReconciliation } from "./services/question-inventory.service.js";
import { initMockTestTimerWorker } from "./workers/timer.worker.js";
import { mongoConnect } from "./utils/db.js";
import indexRoute from "./routes/index.routes.js";
import authRoute from "./routes/auth.route.js";
import { globalErrorHandler } from "./middlewares/error-handler.middleware.js";
import { authMiddleware } from "./middlewares/auth.middleware.js";
import courseRoute from "./routes/course.route.js";
import pyqMediaRoute from "./routes/pyq-media.route.js";
import { allowedOrigins } from "./helper/cookie-config.js";
import { ensureSecrets } from "./utils/generate-token.js";

// Load environment variables
dotenv.config();
ensureSecrets();

const app = express();
const PORT = process.env.PORT || 5000;
if (process.env.TRUST_PROXY_HOPS) {
  const hops = Number(process.env.TRUST_PROXY_HOPS);
  if (!Number.isInteger(hops) || hops < 0) throw new Error("TRUST_PROXY_HOPS must be a non-negative integer");
  app.set("trust proxy", hops);
}

// --- Global Middlewares ---
app.use(
  cors({
    origin: (origin, callback) => callback(null, !origin || allowedOrigins.has(origin)),
    credentials: true,
  }),
);
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());
app.use(passport.initialize());

// Rate Limiting Middleware

app.use(limiter);
// --- Routes ---
app.use("/auth", authRoute);
app.use("/media/pyq", pyqMediaRoute);
app.use("/api", courseRoute);
app.use("/api", authMiddleware, indexRoute);


// --- Global Error Handler ---
app.use(globalErrorHandler);


mongoConnect(() => {
  startAttemptCoach();
  startInventoryReconciliation();
  initMockTestTimerWorker();
  const server = createServer(app);
  attachBlitz(server);
  server.listen(PORT, () => {
    console.log(`🚀 Server is running on port ${PORT}!`);
  });
});
