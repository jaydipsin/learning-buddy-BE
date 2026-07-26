import { z } from 'zod'

export const completeProfileValidator = z.object({
    id: z.string().min(1, 'User id is required'),
    role: z.enum(["ADMIN", "TEACHER", "STUDENT", "PARENT"]),
    userName: z.string().min(1, 'User name is required'),
    parentNumber: z.string().optional(),
    organizationName: z.string().optional(),
    avatar: z.string().optional(),
    course: z.array(z.string()).optional(),
    organizationEmail: z.string().email().optional(),
})
export type ICompleteProfileRequest = z.infer<typeof completeProfileValidator>