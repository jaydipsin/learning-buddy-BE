import {
  generateAccessToken,
  generateRefreshToken,
  generateResetPasswordToken,
} from "../utils/generate-token.js";
import User, { IUser } from "../models/user.model.js";
import bcrypt from "bcrypt";
import {
  ILoginRequest,
  ILogoutParams,
  IRegisterRequest,
} from "../validators/auth.validator.js";
import { ApiError } from "../utils/ApiError.js";
import jwt from "jsonwebtoken";
import { blacklistToken } from "../utils/token-blacklist.js";
import { IJwtPayload as JwtPayload } from "../types/jwt.interface.js";
import Course from "../models/course.model.js";
import { LoginMetadata } from "../types/global.types.js";
import Subject from "../models/subject.model.js";
import { IAuthResponse, IUserProfile } from "../types/auth.interface.js";
import mongoose from "mongoose";
import crypto from "crypto";
import Otp from "../models/otp.model.js";
import { sendOtpEmail, sendPasswordResetEmail } from "./email.service.js";
import {
  buildOtpVerificationEmailHtml,
  buildPasswordResetEmailHtml,
  OTP_VERIFICATION_EMAIL_SUBJECT,
  PASSWORD_RESET_EMAIL_SUBJECT,
} from "../constants.js";


export const registerUserService = async (
  userData: IRegisterRequest,
): Promise<Partial<IAuthResponse>> => {
  console.log("userData:", userData);
  const existingUser = await User.findOne({
    $or: [{ email: userData.email }, { userName: userData.userName }],
  });
  console.log("Existing user:", existingUser);
  if (existingUser) {
    console.log("verfied")
    if (existingUser.isUserVerified) {
      throw new ApiError("Account already exists", 409);
    } else {
      console.log("unverfied")
      await generateOtpService(existingUser.email, existingUser._id);
      throw new ApiError("Account exists but is not verified. OTP sent again. Try to login and verify with otp", 409);
    }


  }

  const hashPassword = await bcrypt.hash(userData.password, 10);

  const courseIds = await Promise.all(
    userData.course.map(async (courseId: string) => {
      const existingCourse = await Course.findOne({ _id: courseId });
      return existingCourse?._id;
    }),
  );
  const filteredCourseIds = courseIds.filter(
    (courseId: mongoose.Types.ObjectId | undefined) => courseId !== undefined,
  );

  const newUser = await User.create({
    userName: userData.userName,
    email: userData.email,
    password: hashPassword,
    course: filteredCourseIds,
    activeCourse: filteredCourseIds[0],
    role: userData.role,
    isUserVerified: false,
  });

  await generateOtpService(userData.email);

  if (!newUser) {
    throw new ApiError("Failed to create user", 500);
  }

  await newUser.save();

  const userResponse: IUserProfile = {
    _id: newUser._id,
    email: newUser.email,
    userName: newUser.userName,
    course: newUser.course,
    streak: newUser.streak,
    role: newUser.role,
    isUserVerified: newUser.isUserVerified,
    activeCourse: newUser.activeCourse,
    isPremium: newUser.isPremium,
  };

  return {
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

  if (!user.isUserVerified) {
    await generateOtpService(user.email, user._id);
    return {
      accessToken: null,
      userData: {
        _id: user._id,
        email: user.email,
        userName: user.userName,
        course: user.course,
        streak: user.streak,
        activeCourse: user.activeCourse,
        role: user.role,
        isUserVerified: user.isUserVerified,
        isPremium: user.isPremium,
      },
      message: "User is not verified. OTP sent again. Try to login and verify with otp",
    }
  }

  const refreshToken = generateRefreshToken({
    _id: user._id,
    email: user.email,
    role: user.role,
  });
  const accessToken = generateAccessToken({
    _id: user._id,
    email: user.email,
    role: user.role,
  });
  user.refreshToken = refreshToken;
  await user.save();

  // need to uncomment for production

  const loginDateTime = new Date();
  const ipAddress = metadata?.ipAddress || "Unknown IP";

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
    course: user.course,
    streak: user.streak,
    activeCourse: user.activeCourse,
    role: user.role,
    isUserVerified: user.isUserVerified,
    isPremium: user.isPremium,
  };

  if (!user.isUserVerified) {
    return {
      accessToken: null,
      userData: userResponse,
      message: "User is not verified. Please verify your email address.",
    };
  }

  return {
    accessToken,
    userData: userResponse,
    refreshToken,
    message: "User logged in successfully",
  };
};

export const generateOtpService = async (
  email: string,
  userId?: mongoose.Types.ObjectId,
) => {
  try {
    const otp = crypto.randomInt(100000, 999999).toString();
    const hashedOtp = await bcrypt.hash(otp, 10);

    await Otp.findOneAndUpdate(
      { email },
      {
        otpHash: hashedOtp,
        expiresAt: new Date(Date.now() + 5 * 60 * 1000),
      },
      {
        upsert: true,
        new: true,
      },
    );

    const otpEmailHtml = buildOtpVerificationEmailHtml({ otp });
    sendOtpEmail(email, OTP_VERIFICATION_EMAIL_SUBJECT, { html: otpEmailHtml });
  } catch (error) {
    console.error("Error generating OTP:", error);
    throw new ApiError("Failed to generate OTP", 500);
  }
};

export const verifyOtpService = async (email: string, otp: string) => {
  try {
    const otpRecord = await Otp.findOne({ email });
    if (!otpRecord) {
      throw new ApiError("User not found", 404);
    }
    if (otpRecord.expiresAt < new Date()) {
      await Otp.deleteOne({ email });
      throw new ApiError("OTP expired", 400);
    }
    const isOtpValid = await bcrypt.compare(otp, otpRecord.otpHash);
    if (!isOtpValid) {
      throw new ApiError("Invalid OTP", 400);
    }

    const user = await User.findOne({ email });
    if (!user) {
      throw new ApiError("User not found", 404);
    }
    if (user.isUserVerified) {
      throw new ApiError("User already verified", 400);
    }
    await Otp.deleteOne({ email });
    user.isUserVerified = true;

    const refreshToken = generateRefreshToken({
      _id: user._id,
      email: user.email,
      role: user.role,
    });
    const accessToken = generateAccessToken({
      _id: user._id,
      email: user.email,
      role: user.role,
    });

    user.refreshToken = refreshToken;
    await user.save();

    return {
      accessToken,
      refreshToken,
      message: "OTP verified successfully",
    };
  } catch (error) {
    if (error instanceof ApiError) {
      throw error;
    }

    console.error(error);

    throw new ApiError("Internal server error", 500);
  }
};

export const forgotPasswordService = async (email: string) => {
  const user = await User.findOne({ email }).select(
    "+resetToken +resetTokenExpires",
  );

  if (!user) {
    return {
      message:
        "If an account with that email exists, a password reset link has been sent.",
    };
  }

  if (!user.isUserVerified) {
    throw new ApiError(
      "Please verify your email before resetting your password.",
      403,
    );
  }

  if (
    user.resetToken &&
    user.resetTokenExpires &&
    user.resetTokenExpires > new Date()
  ) {
    return {
      message:
        "A password reset link has already been sent. Please check your email.",
    };
  }

  const resetToken = generateResetPasswordToken({
    _id: user._id.toString(),
    email: user.email,
    role: user.role,
  });

  user.resetToken = resetToken.hashedToken;
  user.resetTokenExpires = resetToken.resetTokenExpiresTime;
  await user.save();

  const baseUrl = process.env.CLIENT_URL || "http://localhost:8100";
  const resetUrl = `${baseUrl}/reset-password?token=${resetToken.token}`;

  const resetEmailHtml = buildPasswordResetEmailHtml({ resetUrl });
  await sendPasswordResetEmail(user.email, PASSWORD_RESET_EMAIL_SUBJECT, {
    html: resetEmailHtml,
  });

  return {
    message: "Password reset link sent successfully.",
  };
};

export const resetPasswordService = async (
  token: string,
  newPassword: string,
) => {
  try {
    const hashedToken = crypto
      .createHash("sha256")
      .update(token)
      .digest("hex");

    const user = await User.findOne({
      resetToken: hashedToken,
    }).select("+resetToken +resetTokenExpires +password");

    if (!user) {
      throw new ApiError("Invalid or expired reset token", 400);
    }

    if (!user.resetTokenExpires || user.resetTokenExpires < new Date()) {
      user.resetToken = undefined;
      user.resetTokenExpires = undefined;
      await user.save();
      throw new ApiError(
        "Password reset token has expired. Please request a new one.",
        400,
      );
    }

    const hashPassword = await bcrypt.hash(newPassword, 10);
    user.password = hashPassword;
    user.resetToken = undefined;
    user.resetTokenExpires = undefined;
    await user.save();

    return {
      message: "Password reset successful",
    };
  } catch (error) {
    if (error instanceof ApiError) {
      throw error;
    }
    console.error("Error resetting password:", error);
    throw new ApiError("Internal server error", 500);
  }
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
