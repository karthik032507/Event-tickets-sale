import nodemailer from "nodemailer";
import { env } from "../config/env.js";
import { logger } from "../utils/logger.js";

let transport;

// D79: real SMTP if SMTP_HOST is set (production). Otherwise Ethereal: a free fake SMTP server that
// accepts the email and gives a preview link instead of delivering it. Nothing reaches a real inbox.
export async function createMailTransport() {
  if (env.SMTP_HOST) {
    transport = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_SECURE,
      auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
    });
    logger.info({ host: env.SMTP_HOST, port: env.SMTP_PORT }, "Mail transport: SMTP");
    return;
  }
  const account = await nodemailer.createTestAccount(); // throwaway Ethereal inbox, new each start
  transport = nodemailer.createTransport({
    host: account.smtp.host,
    port: account.smtp.port,
    secure: account.smtp.secure,
    auth: { user: account.user, pass: account.pass },
  });
  logger.info("Mail transport: Ethereal (fake inbox, preview links in the log)");
}

const rupees = (n) => `Rs ${n.toLocaleString("en-IN")}`;

export async function sendBookingConfirmation(booking) {
  const { user, event } = booking;
  const when = new Date(event.eventDate).toLocaleString("en-IN", { dateStyle: "full", timeStyle: "short" });
  const lines = [
    `Hi ${user.name},`,
    "",
    `Your booking is confirmed: ${booking.quantity} ticket(s) for ${event.title}.`,
    `When:   ${when}`,
    `Where:  ${event.venue}`,
    `Paid:   ${rupees(booking.totalAmount)}`,
    `Booking id: ${booking._id}`,
    "",
    "See you there!",
  ];
  const info = await transport.sendMail({
    from: env.MAIL_FROM,
    to: user.email,
    subject: `Booking confirmed: ${event.title}`,
    text: lines.join("\n"),
  });
  // Only Ethereal returns a preview URL; real SMTP returns false here.
  return { messageId: info.messageId, previewUrl: nodemailer.getTestMessageUrl(info) || undefined };
}
