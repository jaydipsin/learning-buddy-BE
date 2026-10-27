import express, { Request, Response, NextFunction } from "express";
import cors from "cors";
import dotenv from "dotenv";
import cookieParser from "cookie-parser";
import passport from "./src/config/passport.js";
import { limiter } from "./src/middlewares/limiter.js";

// Note: If your tsconfig uses "moduleResolution": "nodenext",
// keeping the .js extension here is actually correct and required by Node!
import { mongoConnect } from "./src/utils/db.js";
import indexRoute from "./src/routes/index.routes.js";
import authRoute from "./src/routes/auth.route.js";
import { globalErrorHandler } from "./src/middlewares/error-handler.middleware.js";
import { authMiddleware } from "./src/middlewares/auth.middleware.js";
import courseRoute from "./src/routes/course.route.js";

// Load environment variables
dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;

// --- Global Middlewares ---
app.use(
  cors({
    origin: ["http://localhost:8100", "http://localhost:8101"],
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
app.use("/api", courseRoute);
app.use("/api", authMiddleware, indexRoute);


// --- Global Error Handler ---
app.use(globalErrorHandler);


mongoConnect(() => {
  app.listen(PORT, () => {
    console.log(`🚀 Server is running on port ${PORT}!`);
  });
});
