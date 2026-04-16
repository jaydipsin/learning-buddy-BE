type LoginNotificationEmailParams = {
	loginDateTime: Date | string;
	ipAddress: string;
};

export const LOGIN_NOTIFICATION_EMAIL_SUBJECT =
	"Security Alert: New Login to Your Learning Buddy Account";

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