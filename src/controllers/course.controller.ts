import { NextFunction, Request, Response } from "express";
import Course from "../models/course.model.js";

export const getAllCourse = async (req: Request, res: Response, next: NextFunction) => {
    const courses = await Course.find();
    return res.status(200).json({
        message: "courses fetched successfully",
        courses,
    });
}
