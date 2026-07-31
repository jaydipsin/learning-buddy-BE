import { Types } from "mongoose";

export interface IUserProfile {
  _id: Types.ObjectId;
  email: string;
  userName: string;
  role: "admin" | "student";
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
