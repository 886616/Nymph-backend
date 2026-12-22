import crypto from "crypto";
import "../../env";

const API_BASE = "https://api.razorpay.com/v1";
const REQUEST_TIMEOUT_MS = 15_000;

export type RazorpayOrder = {
  id: string;
  amount: number;
  amount_paid: number;
  currency: string;
  receipt: string;
  status: "created" | "attempted" | "paid";
};

export type RazorpayPayment = {
  id: string;
  order_id: string | null;
  amount: number;
  currency: string;
  status: "created" | "authorized" | "captured" | "refunded" | "failed";
  captured: boolean;
  international?: boolean;
  method?: string;
  email?: string;
  contact?: string;
  error_description?: string | null;
};

export class RazorpayApiError extends Error {
  constructor(public httpStatus: number, message: string) {
    super(message);
    this.name = "RazorpayApiError";
  }
}

const keyId = () => (process.env.RAZORPAY_KEY_ID || "").trim();
const keySecret = () => (process.env.RAZORPAY_KEY_SECRET || "").trim();
const webhookSecret = () => (process.env.RAZORPAY_WEBHOOK_SECRET || "").trim();

export const isRazorpayConfigured = (): boolean => Boolean(keyId() && keySecret());
export const isWebhookConfigured = (): boolean => Boolean(webhookSecret());
/** The public key id the frontend needs to open Checkout. Safe to expose. */
export const getPublicKeyId = (): string => keyId();

async function call<T>(method: "GET" | "POST", path: string, body?: object): Promise<T> {
  console.log("RAZORPAY CONFIG:", {
  pid: process.pid,
  keyId: keyId(),
  secretExists: !!keySecret(),
  secretLength: keySecret().length,
  secretFingerprint: crypto
    .createHash("sha256")
    .update(keySecret())
    .digest("hex")
    .substring(0, 12),
});
  if (!isRazorpayConfigured()) throw new RazorpayApiError(503, "Razorpay keys are not configured");

  const auth = Buffer.from(`${keyId()}:${keySecret()}`).toString("base64");
  let response: Response;
  let data: any;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method,
      headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    data = await response.json().catch(() => ({}));
  } catch (err: any) {
    throw new RazorpayApiError(502, `Razorpay unreachable: ${err?.message || err}`);
  }

  if (!response.ok) {
    throw new RazorpayApiError(response.status, data?.error?.description || `Razorpay HTTP ${response.status}`);
  }
  return data as T;
}

export const createOrder = (input: {
  amount: number;
  currency: string;
  receipt: string;
  notes?: Record<string, string>;
}) => call<RazorpayOrder>("POST", "/orders", input);

export const fetchPayment = (paymentId: string) =>
  call<RazorpayPayment>("GET", `/payments/${encodeURIComponent(paymentId)}`);

export const capturePayment = (paymentId: string, amount: number, currency: string) =>
  call<RazorpayPayment>("POST", `/payments/${encodeURIComponent(paymentId)}/capture`, { amount, currency });


const hmacHex = (secret: string, data: string | Buffer) =>
  crypto.createHmac("sha256", secret).update(data).digest("hex");

const safeEqualHex = (expected: string, received: unknown): boolean => {
  if (typeof received !== "string" || !/^[a-f0-9]{64}$/i.test(received)) return false;
  const a = Buffer.from(expected, "hex");
  const b = Buffer.from(received.toLowerCase(), "hex");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

export const verifyCheckoutSignature = (orderId: string, paymentId: string, signature: unknown): boolean => {
  if (!isRazorpayConfigured()) return false;
  return safeEqualHex(hmacHex(keySecret(), `${orderId}|${paymentId}`), signature);
};

export const verifyWebhookSignature = (rawBody: Buffer, signature: unknown): boolean => {
  if (!isWebhookConfigured()) return false;
  return safeEqualHex(hmacHex(webhookSecret(), rawBody), signature);
};
