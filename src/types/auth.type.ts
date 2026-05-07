import { Types } from "mongoose";

export interface IUserProfile {
  _id: Types.ObjectId ;
  email: string;
  userName: string;
  organizationName?: string;
  parentNumber?: string;
  role: 'admin' | 'teacher' | 'student' | 'parent';
  course: {
    _id: Types.ObjectId;
    name: string;
    isCurrentlyActive: boolean;
    subjects: {
      _id: Types.ObjectId;
      name: string;
    }[];
  }[];
  streak: number;
  isPremium: boolean;
}


export interface IAuthResponse {
  accessToken: string;
  refreshToken: string;
  userData: IUserProfile;
  message: string;
}