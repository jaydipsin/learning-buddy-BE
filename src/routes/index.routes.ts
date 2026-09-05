import express from "express";
import userRoute from "./user.route.js";
import dashboardRoute from "./dashboard.route.js";
import testRoute from "./test.route.js";
import profile from './user-profile.route.js'
import { authMiddleware } from "../middlewares/auth.middleware.js";
const router = express.Router();

router.use("/user", userRoute);
router.use("/dashboard",authMiddleware, dashboardRoute);
router.use("/test", authMiddleware,testRoute);
router.use("/",authMiddleware,profile)

export default router;
