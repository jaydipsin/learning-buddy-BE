import { z } from 'zod'

const ALLOWED_ROLES = ["ADMIN", "STUDENT", "admin", "student", "Admin", "Student"] as const;

export const completeProfileValidator = z.object({
    id: z.string().min(1, 'User id is required'),
    role: z.enum(ALLOWED_ROLES, {
        message: "Invalid role",
    }).transform((val) => val.toLowerCase() as "admin" | "student"),
    userName: z.string().min(1, 'User name is required'),
    avatar: z.string().optional(),
    course: z.array(z.string()).optional(),
})
export type ICompleteProfileRequest = z.infer<typeof completeProfileValidator>