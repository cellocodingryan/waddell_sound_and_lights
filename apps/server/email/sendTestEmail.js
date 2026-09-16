import "dotenv/config";
import { sendEmail } from "./sendEmail.js";

const { TEST_EMAIL_RECIPIENT } = process.env;

if (!TEST_EMAIL_RECIPIENT) {
  throw new Error("TEST_EMAIL_RECIPIENT is required to send a test email.");
}

async function main() {
  const result = await sendEmail({
    to: [TEST_EMAIL_RECIPIENT],
    subject: "You are awesome!",
    text: "Congrats for sending test email with Mailtrap!",
    category: "Integration Test",
  });

  console.log("Mailtrap send result:", result);
}

main().catch((error) => {
  console.error("Failed to send test email", error);
  process.exitCode = 1;
});
