import nodemailer from "nodemailer";
import { MailtrapTransport } from "mailtrap";

const {
  MAILTRAP_TOKEN = process.env.MailTrapToken,
  MAIL_FROM_ADDRESS = process.env.MailTrapSendEmail || "hello@waddellsoundandlights.com",
  MAIL_FROM_NAME = "Waddell Sound & Lights",
} = process.env;

if (!MAILTRAP_TOKEN) {
  throw new Error("MAILTRAP_TOKEN is required to send email.");
}

export const defaultSender = {
  address: MAIL_FROM_ADDRESS,
  name: MAIL_FROM_NAME,
};

export const mailTransport = nodemailer.createTransport(
  MailtrapTransport({
    token: MAILTRAP_TOKEN,
  })
);
