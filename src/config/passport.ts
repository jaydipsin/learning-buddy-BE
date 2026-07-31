import passport, { Profile } from "passport";
import { Strategy as GoogleStrategy } from "passport-google-oauth20";
import dotenv from 'dotenv';
import User from "../models/user.model.js";
dotenv.config();

const client_id = process.env.GOOGLE_CLIENT_ID;
const client_secret = process.env.GOOGLE_CLIENT_SECRET;
const callback_url = process.env.GOOGLE_CALLBACK_URL;

console.log(client_id, client_secret, callback_url)

passport.serializeUser((user: any, done) => {
    done(null, user.id)
})

passport.deserializeUser(async (id: string, done) => {
    try {
        const user = await User.findById(id);
        done(null, user)
    } catch (error) {
        done(error, null)
    }
})

passport.use(new GoogleStrategy({
    clientID: client_id,
    clientSecret: client_secret,
    callbackURL: callback_url
},
    async (accessToken: string, refreshToken: string, proile: Profile, done: any) => {
        try {
            const googleId = proile.id;
            let user = await User.findOne({ googleId });
            if (!user) {
                const email = proile.emails?.[0].value;
                const displayName = proile.displayName || 'User';
                if (!email) {
                    throw new Error('No email provided by Google');
                }
                user = await User.create({
                    googleId,
                    email,
                    userName: displayName.toLowerCase().replace(/\s+/g, '_'),
                    isUserVerified: true,
                    role: "student",
                    password: "[PASSWORD]",
                    course: [],
                    activeCourse: null
                })
            }
            done(null, user);
        } catch (error) {
            done(error, false)
        }
    }
))


export default passport;