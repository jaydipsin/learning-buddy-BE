import { JwtPayload } from "jsonwebtoken";
import mongoose from "mongoose";

export interface IJwtPayload extends JwtPayload {
  _id: string;
  email: string;
  role: string;
}

export interface ITokenData {
  _id: string | mongoose.Types.ObjectId;
  email: string;
  role: string;
}

