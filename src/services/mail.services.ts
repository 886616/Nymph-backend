import logger from "../logger";
import { sendEmail } from "../server/email";

export type OutgoingEmail = { to: string; subject: string; text: string; html: string };

export async function deliverEmail(mail: OutgoingEmail): Promise<string> {
  const subject = mail.subject.replace(/[\r\n]+/g, " ").trim();
  const { messageId } = await sendEmail({ to: mail.to, subject, text: mail.text, html: mail.html });
  logger.info("Email sent", { to: mail.to, subject, messageId });
  return messageId;
}
