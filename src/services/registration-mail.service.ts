import { deliverEmail } from "./mail.services";
import logger from "../logger";
import { EventRegistration, toReferenceCode } from "../entity/common/event-registration";
import { SeminarEvent } from "../entity/common/seminar-event";
import { formatMoney } from "./pricing.service";
import { cleanLine, escapeHtml } from "../utils/text";

const DEFAULT_ADMIN_EMAIL = "info@nymphinternational.com";

const adminRecipients = (): string[] => {
  const list = (process.env.MAIL_ADMIN_TO || DEFAULT_ADMIN_EMAIL)
    .split(",")
    .map((e) => e.trim())
    .filter(Boolean);
  return list.length ? list : [DEFAULT_ADMIN_EMAIL];
};

const formatDate = (ymd: string): string => {
  const d = new Date(`${ymd}T00:00:00Z`);
  return Number.isNaN(d.getTime())
    ? ymd
    : d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
};

const eventDates = (event: SeminarEvent | null): string => {
  if (!event) return "-";
  return event.startDate === event.endDate
    ? formatDate(event.startDate)
    : `${formatDate(event.startDate)} – ${formatDate(event.endDate)}`;
};

const venue = (event: SeminarEvent | null): string => {
  if (!event) return "-";
  const parts = [event.venueName, event.venueAddress].filter(Boolean);
  return parts.length ? parts.join(", ") : `${event.city}, ${event.country} (venue details will be shared soon)`;
};

type Row = [label: string, value: string];

const toText = (rows: Row[]) => rows.map(([k, v]) => `${k}: ${v}`).join("\n");

const toHtmlTable = (rows: Row[]) =>
  `<table cellpadding="6" cellspacing="0" style="border-collapse:collapse;font-family:Arial,sans-serif;font-size:14px;">${rows
    .map(
      ([k, v]) =>
        `<tr><td style="border:1px solid #ddd;background:#f7f7f7;font-weight:bold;vertical-align:top;">${escapeHtml(k)}</td>` +
        `<td style="border:1px solid #ddd;white-space:pre-wrap;">${escapeHtml(v)}</td></tr>`,
    )
    .join("")}</table>`;

const wrap = (heading: string, intro: string, rows: Row[], outro = "") => `
<div style="font-family:Arial,sans-serif;color:#222;max-width:640px;">
  <h2 style="margin:0 0 12px;">${escapeHtml(heading)}</h2>
  <p>${escapeHtml(intro)}</p>
  ${toHtmlTable(rows)}
  ${outro ? `<p>${escapeHtml(outro)}</p>` : ""}
</div>`;

export const sendPaymentConfirmationEmails = async (
  reg: EventRegistration,
  event: SeminarEvent | null,
): Promise<"sent" | "failed"> => {
  const ref = toReferenceCode(reg.id);
  const amount = reg.amountMinor != null && reg.currency ? formatMoney(reg.amountMinor, reg.currency) : "-";
  const seminar = event?.title || reg.eventId;

  const bookingRows: Row[] = [
    ["Reference", ref],
    ["Seminar", seminar],
    ["Date", eventDates(event)],
    ["Time", event?.time || "-"],
    ["Venue", venue(event)],
    ["Participants", String(reg.participants)],
    ["Price per participant", reg.unitPrice != null && reg.currency ? `${formatMoney(Math.round(reg.unitPrice * 100), reg.currency)} (${reg.pricingTier})` : "-"],
    ["Amount paid", amount],
    ["Payment ID", reg.razorpayPaymentId || "-"],
  ];

  const adminRows: Row[] = [
    ...bookingRows,
    ["Event ID", reg.eventId],
    ["Order ID", reg.razorpayOrderId || "-"],
    ["Full name", reg.fullName],
    ["Email", reg.email],
    ["Phone / WhatsApp", reg.phone],
    ["Organisation / Business", reg.organisation || "-"],
    ["Designation", reg.designation || "-"],
    ["City", reg.city],
    ["Additional participants", reg.additionalParticipants || "-"],
    ["Comment", reg.notes || "-"],
  ];

  const admins = adminRecipients();
  const userSubject = cleanLine(`Registration confirmed: ${seminar} (${ref})`, 200);
  const adminSubject = cleanLine(`New paid registration: ${seminar} - ${reg.fullName} (${ref})`, 200);

  const userText = `Dear ${reg.fullName},\n\nThank you. Your payment was received and your seat is confirmed.\n\n${toText(bookingRows)}\n\nFor any questions reply to ${admins[0]}.\nNYMPH International LLP`;
  const userHtml = wrap(
    "Your registration is confirmed",
    `Dear ${reg.fullName}, thank you. Your payment was received and your seat is confirmed.`,
    bookingRows,
    `For any questions write to ${admins[0]}. - NYMPH International LLP`,
  );
  const adminText = `A new paid registration was received.\n\n${toText(adminRows)}`;
  const adminHtml = wrap("New paid seminar registration", "A new paid registration was received.", adminRows);

  const jobs: { kind: string; to: string; subject: string; text: string; html: string }[] = [
    { kind: "user", to: reg.email, subject: userSubject, text: userText, html: userHtml },
    ...admins.map((to) => ({ kind: "admin", to, subject: adminSubject, text: adminText, html: adminHtml })),
  ];

  let allSent = true;
  for (const job of jobs) {
    try {
      await deliverEmail({ to: job.to, subject: job.subject, text: job.text, html: job.html });
    } catch (err: any) {
      allSent = false;
      logger.error(`Registration ${job.kind} email failed`, { id: reg.id, to: job.to, error: err?.message || String(err) });
    }
  }
  return allSent ? "sent" : "failed";
};
