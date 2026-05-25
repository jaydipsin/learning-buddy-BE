import express from "express"
import { asyncHandler } from "../middlewares/async-handler.middleware.js"
import { getAllCourse } from "../controllers/course.controller.js"


const Router = express.Router();

Router.get("/learning-buddy/courses", asyncHandler(getAllCourse))

export default Router
