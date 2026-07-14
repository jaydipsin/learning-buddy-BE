import { z } from "zod";
import Course from "../models/course.model.js";

const ALLOWED_ROLES = ["admin", "student", "teacher", "parent", "Admin", "Student", "Teacher", "Parent"] as const;

export const registerSchema = z
  .object({
    userName: z.string().min(1, "User name is required"),

    email: z
      .string()
      .min(1, "Email is required")
      .email("Invalid email address"),

    password: z.string().min(8, "Password must be at least 8 characters long"),

    confirmPassword: z
      .string()
      .min(8, "Confirm password must be at least 8 characters long"),

    organizationName: z.string().optional(),

    parentNumber: z.string().optional(),

    studentEmail: z.string().email("Invalid email address").or(z.literal("")).optional(),

    organizationEmail: z.string().email("Invalid email address").or(z.literal("")).optional(),

    course: z.array(z.string()),

    role: z.enum(ALLOWED_ROLES, {
      message: "Invalid role",
    }).transform((val) => val.toLowerCase() as "admin" | "student" | "teacher" | "parent"),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });

export const loginSchema = z.object({
  email: z.string().min(1, "Email is required").email("Invalid email address"),
  password: z.string().min(8, "Password must be at least 8 characters long"),
});

export type IRegisterRequest = z.infer<typeof registerSchema>;
export type ILoginRequest = z.infer<typeof loginSchema>;
export type ILogoutParams = {
  refreshToken: string;
  accessToken: string;
};
