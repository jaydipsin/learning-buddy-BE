import {
  generateAccessToken,
  generateRefreshToken,
} from "../utils/generate-token.js";
import User from "../models/user.model.js";
import bcrypt from "bcrypt";
import {
  ILoginRequest,
  ILogoutParams,
  IRegisterRequest,
} from "../validators/auth.validator.js";
import { ApiError } from "../utils/ApiError.js";
import jwt from "jsonwebtoken";
import { blacklistToken } from "../utils/token-blacklist.js";
import { JwtPayload } from "../types/jwt.types.js";
import Course from "../models/course.model.js";
import { LoginMetadata } from "../types/global.types.js";
import Subject from "../models/subject.model.js";
import { IAuthResponse, IUserProfile } from "../types/auth.type.js";

export const registerUserService = async (userData: IRegisterRequest): Promise<IAuthResponse> => {
  const user = await User.findOne({
    $or: [{ email: userData.email }, { userName: userData.userName }],
  });
  console.log("Tokens generated:", userData); // Debug log

  if (user) {
    throw new ApiError("User already exists", 400);
  }

  const hashPassword = await bcrypt.hash(userData.password, 10);

  let course = await Course.findOne({ name: userData.course.name });
  if (!course) {
    course = await Course.create({ name: userData.course.name });
  }

  let subjects = userData.course.subjects?.map((subject) => ({
    ...subject,
    courseId: course._id.toHexString(),
  }));

  // Add the new subject to Subject collection if it doesn't exist
  if (subjects) {
    for (const subject of subjects) {
      if (!subject._id) {
        const existingSubject = await Subject.findOne({ name: subject.name });
        if (!existingSubject) {
          const newSubject = {
            name: subject.name,
            courseId: course._id.toHexString(),
          };
          const savedSubject =  await Subject.create(newSubject);
          subjects.push(newSubject);
          subject._id = savedSubject._id.toHexString(); // Update the subject with the new _id
        } else {
          subject._id = existingSubject._id.toHexString(); // Use existing subject's _id
        }
      }
    }
  }

  const newUser = await User.create({
    userName: userData.userName,
    email: userData.email,
    password: hashPassword,
    organizationName: userData.organizationName,
    parentNumber: userData.parentNumber,
    course: [
      {
        _id: course._id,
        name: course.name,
        subjects: subjects,
        isCurrentlyActive: true,
      },
    ],
    role: userData.role,
  });

  if (!newUser) {
    throw new ApiError("Failed to create user", 500);
  }

  const refreshToken = generateRefreshToken({
    _id: newUser._id,
    email: newUser.email,
    role: newUser.role,
  });
  const accessToken = generateAccessToken({
    _id: newUser._id,
    email: newUser.email,
    role: newUser.role,
  });

  newUser.refreshToken = refreshToken;
  await newUser.save();

  const userResponse: IUserProfile = {
    _id: newUser._id,
    email: newUser.email,
    userName: newUser.userName,
    organizationName: newUser.organizationName,
    parentNumber: newUser.parentNumber,
    course: newUser.course,
    streak: newUser.streak,
    role: newUser.role,
    isPremium: newUser.isPremium,
  }

  return {
    accessToken,
    refreshToken,
    message: "User created successfully",
    userData: userResponse,
  };
};

export const loginUserService = async (
  userData: ILoginRequest,
  metadata?: LoginMetadata,
): Promise<IAuthResponse> => {
  const { email, password } = userData;

  const user = await User.findOne({ email }).select("+password");

  console.log("User found:", user); // Debug log
  console.log("User found:", email); // Debug log
  if (!user) {
    throw new ApiError("Invalid email or password", 401);
  }

  const isPasswordValid = await bcrypt.compare(
    password,
    user.password as string,
  );

  if (!isPasswordValid) {
    throw new ApiError("Invalid  password", 401);
  }

  const refreshToken = generateRefreshToken(user);
  const accessToken = generateAccessToken(user);
  user.refreshToken = refreshToken;
  await user.save();

  // need to uncomment for production

  // const loginDateTime = new Date();
  // const ipAddress = metadata?.ipAddress || "Unknown IP";

  // void sendEmail(user.email, LOGIN_NOTIFICATION_EMAIL_SUBJECT, {
  //   text: buildLoginNotificationEmailText({ loginDateTime, ipAddress }),
  //   html: buildLoginNotificationEmailHtml({ loginDateTime, ipAddress }),
  // }).catch((error) => {
  //   console.error("Failed to send login notification email", error);
  // });

  const userResponse: IUserProfile = {
    _id: user._id,
    email: user.email,
    userName: user.userName,
    organizationName: user.organizationName,
    parentNumber: user.parentNumber,
    course: user.course,
    streak: user.streak,
    role: user.role,
    isPremium: user.isPremium,
  }

  return {
    accessToken,
    userData: userResponse,
    refreshToken,
    message: "User logged in successfully",
  };
};

export const logoutUserService = async ({
  refreshToken,
  accessToken,
}: ILogoutParams) => {
  const user = jwt.verify(
    refreshToken,
    process.env.JWT_REFRESH_SECRET_KEY,
  ) as JwtPayload;
  if (!user) {
    throw new ApiError("Invalid refresh token", 401);
  }
  const accessTokenUser = jwt.verify(
    accessToken,
    process.env.JWT_ACCESS_SECRET_KEY,
  ) as JwtPayload;

  const dbUser = await User.findOne({ _id: user._id });
  if (!dbUser) {
    throw new ApiError("User not found", 400);
  }

  dbUser.refreshToken = null;
  await dbUser.save();

  blacklistToken(refreshToken, user.exp);
  blacklistToken(accessToken, accessTokenUser.exp);

  return {
    message: "User logged out successfully",
  };
};
