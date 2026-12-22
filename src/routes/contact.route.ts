import express, { Request, Response } from "express";
import rateLimit from "express-rate-limit";
import logger from "../logger";
import { deliverEmail } from "../services/mail.services";
import { cleanLine, cleanText, escapeHtml, EMAIL_REGEX } from "../utils/text";

const router = express.Router();

const contactLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { status: false, message: "Too many messages. Please wait a few minutes and try again." },
});

const adminRecipients = () =>
  (process.env.MAIL_ADMIN_TO || "info@nymphinternational.com").split(",").map((e) => e.trim()).filter(Boolean);

router.post("/send-message", contactLimiter, async (req: Request, res: Response) => {
  const b = req.body || {};

  if (cleanLine(b.website, 200)) return res.status(201).json({ status: true, message: "Message sent." });

  const d = {
    name: cleanLine(b.name, 100),
    email: cleanLine(b.email, 254).toLowerCase(),
    company: cleanLine(b.company, 150),
    subject: cleanLine(b.subject, 150),
    message: cleanText(b.message, 3000),
  };

  if (!d.name) return res.status(400).json({ status: false, message: "Please enter your name." });
  if (!EMAIL_REGEX.test(d.email))
    return res.status(400).json({ status: false, message: "Please enter a valid email address." });
  if (!d.message) return res.status(400).json({ status: false, message: "Please enter your message." });

  const text = [
    `Name: ${d.name}`,
    `Email: ${d.email}`,
    `Company: ${d.company || "-"}`,
    `Subject: ${d.subject || "-"}`,
    "",
    d.message,
  ].join("\n");

  try {
    const subject = cleanLine(`Website enquiry: ${d.subject || "Contact form"} - ${d.name}`, 200);
    const html = `<div style="font-family: Arial, sans-serif;"><h2>New Website Enquiry</h2><pre style="white-space: pre-wrap; font-family: Arial, sans-serif;">${escapeHtml(text)}</pre></div>`;
    for (const to of adminRecipients()) {
      await deliverEmail({ to, subject, text, html });
    }
    return res.status(201).json({ status: true, message: "Message sent." });
  } catch (err: any) {
    logger.error("Contact email failed", { error: err?.message });
    return res.status(500).json({ status: false, message: "Could not send your message. Please try again." });
  }
});

export const contactRouter = router;
