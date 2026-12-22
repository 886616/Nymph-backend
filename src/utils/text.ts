
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

export const cleanText = (v: unknown, max: number): string =>
  typeof v === "string" ? v.replace(CONTROL_CHARS, "").replace(/\r/g, "").trim().slice(0, max) : "";

export const cleanLine = (v: unknown, max: number): string =>
  typeof v === "string"
    ? v.replace(CONTROL_CHARS, "").replace(/[\r\n\t]+/g, " ").replace(/\s{2,}/g, " ").trim().slice(0, max)
    : "";

export const escapeHtml = (s: unknown): string =>
  String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");

export const EMAIL_REGEX = /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]{2,}$/;
