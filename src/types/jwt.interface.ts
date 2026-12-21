import { JwtPayload } from "jsonwebtoken";
import mongoose from "mongoose";

export interface IJwtPayload extends JwtPayload {
  _id: string;
  email: string;
  role: string;
  sid: string;
  tokenUse: "access" | "refresh";
}

export interface ITokenData {
  _id: string | mongoose.Types.ObjectId;
  email: string;
  role: string;
  sid?: string;
}

