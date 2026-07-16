import { Request } from "express";

// Define your User type
interface IReqUSer {
  _id: string;
  email: string;
  role: string;
}

// Extend Express Request and User (since Passport overrides Request.user to be of type Express.User)
declare global {
  namespace Express {
    interface User {
      _id: any;
      email: string;
      role: string;
    }
    interface Request {
      user?: User; // Optional because not all routes need auth
    }
  }
}
