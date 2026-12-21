import { z } from "zod";
import { courseId, studentRole } from "./auth.validator.js";

export const completeProfileValidator = z.object({
  id: z.string().optional(),
  role: studentRole.optional(),
  userName: z.string().trim().min(1, "User name is required").max(50),
  avatar: z.string().trim().max(2048).optional(),
  course: z.array(courseId).min(1, "Select at least one course"),
});
export type ICompleteProfileRequest = z.infer<typeof completeProfileValidator>;
