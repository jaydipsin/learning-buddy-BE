import { z } from "zod";
import { courseId } from "./auth.validator.js";

export const profileUpdateValidator = z
  .object({
    userName: z.string().trim().min(1, "Username is required").max(50).optional(),
    avatar: z.string().trim().max(2048, "Avatar URL is too long").optional(),
    course: z.array(courseId).min(1, "Select at least one course").optional(),
  })
  .refine((profile) => Object.keys(profile).length > 0, {
    message: "At least one profile field is required",
  });

export type IProfileUpdateRequest = z.infer<typeof profileUpdateValidator>;
