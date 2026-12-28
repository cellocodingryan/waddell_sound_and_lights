import nodemailer from "nodemailer";
import { MailtrapTransport } from "mailtrap";

const { MAILTRAP_TOKEN } = process.env;

if (!MAILTRAP_TOKEN) {
  throw new Error("MAILTRAP_TOKEN is required to send email.");
}

export const mailTransport = nodemailer.createTransport(
  MailtrapTransport({
    token: MAILTRAP_TOKEN,
  })
);
