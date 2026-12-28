// Keep mailbox identity independent of the account used to sign in.
export function emailSender() {
  return {
    address: process.env.MAIL_FROM_ADDRESS?.trim() || process.env.MailTrapSendEmail?.trim() || 'hello@waddellsoundandlights.com',
    name: process.env.MAIL_FROM_NAME?.trim() || 'Waddell Sound & Lights',
  };
}
