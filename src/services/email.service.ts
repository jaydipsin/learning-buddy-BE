import nodemailer from "nodemailer";
import dotenv from "dotenv";
dotenv.config();

const testing = process.env.NODE_ENV === "test";
const testSmtpPort = Number(process.env.AUTH_TEST_SMTP_PORT);
const transporter = testing
  ? (Number.isInteger(testSmtpPort) && testSmtpPort > 0 && testSmtpPort <= 65535
    ? nodemailer.createTransport({ host: "127.0.0.1", port: testSmtpPort, secure: false, ignoreTLS: true }) : null)
  : nodemailer.createTransport({
      service: "gmail",
      auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASS },
    });

type SendEmailContent = { text?: string; html?: string };

const sendEmail = async (to: string, subject: string, content: string | SendEmailContent) => {
  const normalized = typeof content === "string" ? { text: content } : content;
  if (!normalized.text && !normalized.html) throw new Error("Email content is required");
  if (!transporter) throw new Error("Test SMTP is disabled; configure a local synthetic receiver");
  await transporter.sendMail({
    from: testing ? "auth-test@example.test" : process.env.EMAIL_USER,
    to, subject, text: normalized.text, html: normalized.html,
  });
};
export const sendOtpEmail = sendEmail;
export const sendPasswordResetEmail = sendEmail;
export const sendLoginEmail = sendEmail;
