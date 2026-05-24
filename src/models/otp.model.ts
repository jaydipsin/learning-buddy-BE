import mongoose from "mongoose";

const OtpSchema = new mongoose.Schema(
  {
    email: {
      type: String,
      required: true,
      unique: true,
    },
    otpHash: {
      type: String,
      required: true,
    },
    expiresAt: {
      type: Date,
      default: Date.now() + 5 * 60 * 1000,
    },
  },
  { timestamps: true },
);


export default mongoose.model("Otp", OtpSchema);