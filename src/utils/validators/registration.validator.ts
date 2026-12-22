import { cleanLine, cleanText, EMAIL_REGEX } from "../text";

export const MAX_PARTICIPANTS = 50;

export type RegistrationInput = {
  eventId: string;
  fullName: string;
  email: string;
  phone: string;
  organisation: string;
  designation: string;
  city: string;
  participants: number;
  additionalParticipants: string;
  notes: string;
};

type Result = { ok: true; data: RegistrationInput } | { ok: false; message: string };

const PHONE_REGEX = /^\+?[0-9\s\-()]{7,25}$/;

export const parseRegistration = (body: any): Result => {
  const b = body && typeof body === "object" ? body : {};

  const d: RegistrationInput = {
    eventId: cleanLine(b.eventId, 120),
    fullName: cleanLine(b.fullName, 100),
    email: cleanLine(b.email, 254).toLowerCase(),
    phone: cleanLine(b.phone, 30),
    organisation: cleanLine(b.organisation ?? b.business, 150),
    designation: cleanLine(b.designation, 100),
    city: cleanLine(b.city, 100),
    participants: typeof b.participants === "string" ? Number(b.participants.trim()) : Number(b.participants),
    additionalParticipants: cleanText(b.additionalParticipants, 2000),
    notes: cleanText(b.comment ?? b.notes, 2000),
  };

  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(d.eventId)) return { ok: false, message: "Please choose a valid seminar." };
  if (d.fullName.length < 2) return { ok: false, message: "Full name is required." };
  if (!EMAIL_REGEX.test(d.email)) return { ok: false, message: "Please enter a valid email address." };

  const digits = d.phone.replace(/\D/g, "");
  if (!PHONE_REGEX.test(d.phone) || digits.length < 7 || digits.length > 15)
    return { ok: false, message: "Please enter a valid phone / WhatsApp number (include the country code for international numbers)." };

  if (!d.organisation) return { ok: false, message: "Organisation / business name is required." };
  if (!d.city) return { ok: false, message: "City is required." };
  if (!Number.isInteger(d.participants) || d.participants < 1 || d.participants > MAX_PARTICIPANTS)
    return { ok: false, message: `Participants must be between 1 and ${MAX_PARTICIPANTS}.` };
  if (b.acceptedTerms !== true) return { ok: false, message: "Please accept the terms to continue." };

  return { ok: true, data: d };
};

export type CheckoutResponse = { orderId: string; paymentId: string; signature: string };

export const parseCheckoutResponse = (body: any): CheckoutResponse | null => {
  const b = body && typeof body === "object" ? body : {};
  const orderId = b.razorpay_order_id;
  const paymentId = b.razorpay_payment_id;
  const signature = b.razorpay_signature;

  if (typeof orderId !== "string" || !/^order_[A-Za-z0-9]{6,30}$/.test(orderId)) return null;
  if (typeof paymentId !== "string" || !/^pay_[A-Za-z0-9]{6,30}$/.test(paymentId)) return null;
  if (typeof signature !== "string" || !/^[a-f0-9]{64}$/i.test(signature)) return null;
  return { orderId, paymentId, signature };
};
