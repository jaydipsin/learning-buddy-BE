import { z } from "zod";

const email = z.string().trim().toLowerCase().email("Invalid email address").max(254);
const password = z.string().min(8, "Password must be at least 8 characters long")
  .refine(value => Buffer.byteLength(value, "utf8") <= 72, "Password must be at most 72 bytes");
export const courseId = z.string().regex(/^[a-f\d]{24}$/i, "Invalid course");
export const studentRole = z.string().transform(value => value.toLowerCase()).pipe(z.literal("student"));

export const registerSchema = z.object({
  userName: z.string().trim().toLowerCase().min(1, "User name is required").max(50),
  email,
  password,
  confirmPassword: password,
  course: z.array(courseId).min(1, "Select at least one course"),
  role: studentRole.default("student"),
}).refine(data => data.password === data.confirmPassword, {
  message: "Passwords do not match", path: ["confirmPassword"],
});

export const loginSchema = z.object({ email, password: z.string().min(1).max(72).refine(value => Buffer.byteLength(value, "utf8") <= 72) });
export const forgotPasswordSchema = z.object({ email });
export const verifyOtpSchema = z.object({ email, otp: z.string().regex(/^\d{6}$/, "Enter a six-digit OTP") });
export const resetPasswordSchema = z.object({
  newPassword: password, confirmNewPassword: password,
}).refine(data => data.newPassword === data.confirmNewPassword, {
  message: "Passwords do not match", path: ["confirmNewPassword"],
});

export type IRegisterRequest = z.infer<typeof registerSchema>;
export type ILoginRequest = z.infer<typeof loginSchema>;
export type ILogoutParams = { refreshToken?: string; accessToken?: string };
