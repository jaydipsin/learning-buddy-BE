import express from "express";
import userRoute from "./user.route.js";
import dashboardRoute from "./dashboard.route.js";
import courseRoute from "./course.route.js";
import testRoute from "./test.route.js";
const router = express.Router();

router.use("/user", userRoute);
router.use("/dashboard", dashboardRoute);
router.use("/test", testRoute);
router.use("/", courseRoute);

export default router;
