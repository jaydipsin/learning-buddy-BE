import express from "express";
import userRoute from "./user.route.js";
import dashboardRoute from "./dashboard.route.js";
import testRoute from "./test.route.js";
import blitzRoute from "./blitz.route.js";
import profile from './user-profile.route.js'
const router = express.Router();

router.use("/user", userRoute);
router.use("/dashboard", dashboardRoute);
router.use("/test", testRoute);
router.use("/blitz", blitzRoute);
router.use("/", profile);

export default router;
