type LoginNotificationEmailParams = {
  loginDateTime: Date | string;
  ipAddress: string;
};

export const LOGIN_NOTIFICATION_EMAIL_SUBJECT =
  "Security Alert: New Login to Your Learning Buddy Account";
export const OTP_VERIFICATION_EMAIL_SUBJECT = "Verify Your Email Address";
const escapeHtml = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\"/g, "&quot;")
    .replace(/'/g, "&#39;");

const formatLoginDateTime = (loginDateTime: Date | string) => {
  const parsedDate =
    loginDateTime instanceof Date ? loginDateTime : new Date(loginDateTime);

  return Number.isNaN(parsedDate.getTime())
    ? "Unknown time"
    : parsedDate.toLocaleString("en-US", {
        year: "numeric",
        month: "long",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        timeZoneName: "short",
      });
};

export const buildLoginNotificationEmailHtml = ({
  loginDateTime,
  ipAddress,
}: LoginNotificationEmailParams) => {
  const formattedDateTime = escapeHtml(formatLoginDateTime(loginDateTime));
  const safeIpAddress = escapeHtml(ipAddress || "Unknown IP");

  return `
		<div style="font-family: Arial, sans-serif; line-height: 1.6; color: #1f2937; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e5e7eb; border-radius: 10px;">
			<h2 style="margin-top: 0; color: #111827;">New Login Detected</h2>
			<p>Your Learning Buddy account was just accessed with the following details:</p>
			<ul style="padding-left: 20px;">
				<li><strong>Date and Time:</strong> ${formattedDateTime}</li>
				<li><strong>IP Address:</strong> ${safeIpAddress}</li>
			</ul>
			<p style="margin-top: 20px; color: #b91c1c; font-weight: 600;">
				If this was not you, please change your password immediately.
			</p>
		</div>
	`.trim();
};

export const buildOtpVerificationEmailHtml = ({
  otp,
  expiryMinutes = 5,
  appName = "Learning Buddy",
}) => {
  const safeOtp = escapeHtml(otp);
  const safeAppName = escapeHtml(appName);

  return `
		<div
			style="
				font-family: Arial, sans-serif;
				background-color: #f3f4f6;
				padding: 40px 20px;
			"
		>
			<div
				style="
					max-width: 600px;
					margin: 0 auto;
					background-color: #ffffff;
					border-radius: 12px;
					overflow: hidden;
					border: 1px solid #e5e7eb;
				"
			>

				<!-- Header -->
				<div
					style="
						background-color: #111827;
						padding: 32px 24px;
						text-align: center;
					"
				>
					<h1
						style="
							margin: 0;
							color: #ffffff;
							font-size: 28px;
						"
					>
						${safeAppName}
					</h1>
				</div>

				<!-- Body -->
				<div style="padding: 40px 32px;">
					<h2
						style="
							margin-top: 0;
							color: #111827;
							font-size: 24px;
						"
					>
						Verify Your Email
					</h2>

					<p
						style="
							color: #4b5563;
							font-size: 16px;
							line-height: 1.6;
						"
					>
						Use the OTP below to verify your email address.
					</p>

					<div
						style="
							margin: 32px 0;
							text-align: center;
						"
					>
						<div
							style="
								display: inline-block;
								padding: 18px 32px;
								background-color: #f3f4f6;
								border-radius: 12px;
								font-size: 32px;
								font-weight: bold;
								letter-spacing: 10px;
								color: #111827;
							"
						>
							${safeOtp}
						</div>
					</div>

					<p
						style="
							color: #6b7280;
							font-size: 14px;
							line-height: 1.6;
						"
					>
						This OTP will expire in ${expiryMinutes} minutes.
					</p>

					<p
						style="
							color: #b91c1c;
							font-size: 14px;
							font-weight: 600;
						"
					>
						Do not share this OTP with anyone.
					</p>
				</div>

				<!-- Footer -->
				<div
					style="
						padding: 20px;
						text-align: center;
						background-color: #f9fafb;
						color: #9ca3af;
						font-size: 13px;
					"
				>
					© ${safeAppName}. All rights reserved.
				</div>
			</div>
		</div>
	`.trim();
};

export const buildLoginNotificationEmailText = ({
  loginDateTime,
  ipAddress,
}: LoginNotificationEmailParams) => {
  const formattedDateTime = formatLoginDateTime(loginDateTime);
  const safeIpAddress = ipAddress || "Unknown IP";

  return [
    "New Login Detected",
    "",
    `Date and Time: ${formattedDateTime}`,
    `IP Address: ${safeIpAddress}`,
    "",
    "If this was not you, please change your password immediately.",
  ].join("\n");
};

export const PASSWORD_RESET_EMAIL_SUBJECT = "Reset Your Password";

export const buildPasswordResetEmailHtml = ({
  resetUrl,
  expiryMinutes = 10,
  appName = "Learning Buddy",
}: {
  resetUrl: string;
  expiryMinutes?: number;
  appName?: string;
}) => {
  const safeResetUrl = escapeHtml(resetUrl);
  const safeAppName = escapeHtml(appName);

  return `
		<div style="font-family: Arial, sans-serif; background-color: #f3f4f6; padding: 40px 20px;">
			<div style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; overflow: hidden; border: 1px solid #e5e7eb;">
				<div style="background-color: #111827; padding: 32px 24px; text-align: center;">
					<h1 style="margin: 0; color: #ffffff; font-size: 28px;">${safeAppName}</h1>
				</div>
				<div style="padding: 40px 32px;">
					<h2 style="margin-top: 0; color: #111827; font-size: 24px;">Reset Your Password</h2>
					<p style="color: #4b5563; font-size: 16px; line-height: 1.6;">
						We received a request to reset your password. Click the button below to set a new password:
					</p>
					<div style="margin: 32px 0; text-align: center;">
						<a href="${safeResetUrl}" style="display: inline-block; padding: 14px 28px; background-color: #2563eb; color: #ffffff; text-decoration: none; border-radius: 8px; font-weight: bold; font-size: 16px;">
							Reset Password
						</a>
					</div>
					<p style="color: #6b7280; font-size: 14px; line-height: 1.6;">
						This password reset link will expire in ${expiryMinutes} minutes.
					</p>
					<p style="color: #9ca3af; font-size: 13px;">
						If you did not request a password reset, you can safely ignore this email.
					</p>
				</div>
				<div style="padding: 20px; text-align: center; background-color: #f9fafb; color: #9ca3af; font-size: 13px;">
					© ${safeAppName}. All rights reserved.
				</div>
			</div>
		</div>
	`.trim();
};

