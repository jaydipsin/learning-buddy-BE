import { Types } from "mongoose";

export interface IUserProfile {
  _id: Types.ObjectId;
  email: string;
  userName: string;
  organizationName?: string;
  parentNumber?: string;
  studentEmail?: string;
  organizationEmail?: string;
  role: "admin" | "teacher" | "student" | "parent";
  course: Types.ObjectId[];
  activeCourse: Types.ObjectId | null;
  streak: number;
  isUserVerified: boolean;
  isPremium: boolean;
}

export interface IAuthResponse {
  accessToken?: string;
  refreshToken?: string;
  userData: IUserProfile;
  message: string;
}
