import { z } from "zod";
import Course from "../models/course.model.js";

const ALLOWED_ROLES = ["admin", "student", "Admin", "Student"] as const;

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

    course: z.array(z.string()),

    role: z.enum(ALLOWED_ROLES, {
      message: "Invalid role",
    }).transform((val) => val.toLowerCase() as "admin" | "student"),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });

export const loginSchema = z.object({
  email: z.string().min(1, "Email is required").email("Invalid email address"),
  password: z.string().min(8, "Password must be at least 8 characters long"),
});

export const forgotPasswordSchema = z.object({
  email: z.string().min(1, "Email is required").email("Invalid email address"),
});

export const resetPasswordSchema = z.object({
  newPassword: z.string().min(8, "Password must be at least 8 characters long"),
  confirmNewPassword: z.string().min(8, "Confirm password must be at least 8 characters long"),
}).refine((data) => data.newPassword === data.confirmNewPassword, {
  message: "Passwords do not match",
  path: ["confirmNewPassword"],
}
);

export type IRegisterRequest = z.infer<typeof registerSchema>;
export type ILoginRequest = z.infer<typeof loginSchema>;
export type ILogoutParams = {
  refreshToken: string;
  accessToken: string;
};
