import express from "express";
import userRoute from "./user.route.js";
import dashboardRoute from "./dashboard.route.js";
const router = express.Router();

router.use("/user", userRoute);
router.use("/dashboard", dashboardRoute);

export default router;
