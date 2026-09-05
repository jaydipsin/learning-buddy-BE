import nodemailer from "nodemailer";
import dotenv from "dotenv";

dotenv.config();

console.log("Email user from env:", process.env.EMAIL_USER); // Debug log

const transporter = nodemailer.createTransport({
  service: "gmail",
  auth: {
    user: process.env.EMAIL_USER, // NOT your real email
    pass: process.env.EMAIL_PASS, // NOT your real password
  },
});

type SendEmailContent = {
  text?: string;
  html?: string;
};

export const sendLoginEmail = async (
  to: string,
  subject: string,
  content: string | SendEmailContent,
) => {
  // const normalizedContent: SendEmailContent =
  //   typeof content === "string" ? { text: content } : content;

  // if (!normalizedContent.text && !normalizedContent.html) {
  //   throw new Error("Email content is required.");
  // }

  // await transporter.sendMail({
  //   from: process.env.EMAIL_USER,
  //   to,
  //   subject,
  //   text: normalizedContent.text,
  //   html: normalizedContent.html,
  // });

  console.log(`Login email sent to ${to} with subject "${subject}"`);
};

export const sendOtpEmail = async (
  to: string,
  subject: string,
  content: string | SendEmailContent,
) => {
  const normalizedContent: SendEmailContent =
    typeof content === "string" ? { text: content } : content;

  if (!normalizedContent.text && !normalizedContent.html) {
    throw new Error("Email content is required.");
  }

  console.log("Email content", normalizedContent);

  await transporter.sendMail({
    from: process.env.EMAIL_USER,
    to,
    subject,
    text: normalizedContent.text,
    html: normalizedContent.html,
  });
  console.log(`OTP email sent to ${to} with subject "${content}"`);
};

export const sendPasswordResetEmail = async (
  to: string,
  subject: string,
  content: string | SendEmailContent,
) => {
  const normalizedContent: SendEmailContent =
    typeof content === "string" ? { text: content } : content;

  if (!normalizedContent.text && !normalizedContent.html) {
    throw new Error("Email content is required.");
  }

  await transporter.sendMail({
    from: process.env.EMAIL_USER,
    to,
    subject,
    text: normalizedContent.text,
    html: normalizedContent.html,
  });
  console.log(`Password reset email sent to ${to}`);
};

