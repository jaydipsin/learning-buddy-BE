import passport, { Profile } from "passport";
import { Strategy as GoogleStrategy } from "passport-google-oauth20";
import dotenv from "dotenv";
import crypto from "crypto";
import User from "../models/user.model.js";
dotenv.config();

export const googleEnabled = Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.GOOGLE_CALLBACK_URL);

export const findGoogleUser = async (profile: Profile) => {
  const email = profile.emails?.find(entry => (entry as { verified?: boolean }).verified === true)?.value?.trim().toLowerCase();
  if (!profile.id || !email) return null;
  const existing = await User.findOne({ googleId: profile.id });
  if (existing) return existing.isUserVerified ? existing : null;
  // Email similarity alone must never link a Google identity to an existing account.
  if (await User.exists({ email })) return null;
  const base = (profile.displayName || "user").toLowerCase().replace(/[^a-z0-9_]+/g, "_").slice(0, 36) || "user";
  try {
    return await User.create({
      googleId: profile.id, email, userName: `${base}_${crypto.randomBytes(5).toString("hex")}`,
      isUserVerified: true, role: "student", course: [], activeCourse: null,
    });
  } catch (error) {
    if (error?.code === 11000) return User.findOne({ googleId: profile.id, isUserVerified: true });
    throw error;
  }
};

if (googleEnabled) {
  passport.use(new GoogleStrategy({
    clientID: process.env.GOOGLE_CLIENT_ID,
    clientSecret: process.env.GOOGLE_CLIENT_SECRET,
    callbackURL: process.env.GOOGLE_CALLBACK_URL,
  }, async (_accessToken, _refreshToken, profile, done) => {
    try {
      done(null, await findGoogleUser(profile) || false);
    } catch (error) {
      done(error, false);
    }
  }));
}

export default passport;
