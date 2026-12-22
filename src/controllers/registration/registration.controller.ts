import { Request, Response } from "express";
import { DataSource, In } from "typeorm";
import logger from "../../logger";
import { SeminarEvent } from "../../entity/common/seminar-event";
import { EventRegistration, PAYMENT_STATUS, toReferenceCode } from "../../entity/common/event-registration";
import { parseCheckoutResponse, parseRegistration } from "../../utils/validators/registration.validator";
import { quotePrice } from "../../services/pricing.service";
import axios from "axios";
import {
  RazorpayApiError,
  RazorpayPayment,
  capturePayment,
  createOrder,
  fetchPayment,
  getPublicKeyId,
  isRazorpayConfigured,
  verifyCheckoutSignature,
  verifyWebhookSignature,
} from "../../services/razorpay.service";
import { sendPaymentConfirmationEmails } from "../../services/registration-mail.service";

// Razorpay rejects orders below 1.00 in the currency
const MIN_ORDER_MINOR = 100;

const fail = (res: Response, status: number, message: string) => res.status(status).json({ status: false, message });

const todayYmd = () => new Date().toISOString().slice(0, 10);

const paidResponse = (res: Response, reg: EventRegistration) =>
  res.status(200).json({
    status: true,
    message: "Payment successful. Your registration is confirmed.",
    data: {
      registrationId: reg.id,
      referenceCode: toReferenceCode(reg.id),
      paymentStatus: PAYMENT_STATUS.PAID,
      paymentId: reg.razorpayPaymentId,
    },
  });

/** The payment must belong to this order and be for exactly the amount and currency we priced. */
const paymentMatches = (reg: EventRegistration, p: RazorpayPayment): boolean =>
  p.order_id === reg.razorpayOrderId && p.amount === reg.amountMinor && p.currency === reg.currency;

/**
 * Marks the registration paid and sends the emails. Safe to call any number of times
 * (browser verify + webhooks): the conditional UPDATE lets only the first caller through,
 * so the emails are sent once.
 */
const markPaidAndNotify = async (db: DataSource, reg: EventRegistration, paymentId: string): Promise<void> => {
  const repo = db.getRepository(EventRegistration);
  const result = await repo.update(
    { id: reg.id, paymentStatus: In([PAYMENT_STATUS.CREATED, PAYMENT_STATUS.FAILED]) },
    { paymentStatus: PAYMENT_STATUS.PAID, razorpayPaymentId: paymentId, paidOn: new Date() },
  );
  if (!result.affected) return; // already marked paid by another request

  logger.info("Registration paid", { id: reg.id, orderId: reg.razorpayOrderId, paymentId });

  // Emails run in the background so the response (or webhook ack) is not held up by the mail gateway
  void (async () => {
    try {
      const fresh = await repo.findOne({ where: { id: reg.id } });
      const event = await db.getRepository(SeminarEvent).findOne({ where: { id: reg.eventId } });
      const emailStatus = await sendPaymentConfirmationEmails(fresh ?? reg, event);
      await repo.update(reg.id, { emailStatus });
    } catch (err: any) {
      logger.error("Sending confirmation emails crashed", { id: reg.id, error: err?.message });
      await repo.update(reg.id, { emailStatus: "failed" }).catch(() => undefined);
    }
  })();
};

/**
 * Checks a payment with Razorpay and, if valid, captures it (when only authorized) and marks the registration paid.
 * Returns the final payment status or "mismatch".
 */
const settlePayment = async (
  db: DataSource,
  reg: EventRegistration,
  payment: RazorpayPayment,
): Promise<RazorpayPayment["status"] | "mismatch"> => {
  if (!paymentMatches(reg, payment)) {
    logger.warn("Payment does not match registration - possible tampering", {
      id: reg.id,
      orderId: reg.razorpayOrderId,
      paymentId: payment.id,
      paymentOrderId: payment.order_id,
      expected: { amount: reg.amountMinor, currency: reg.currency },
      received: { amount: payment.amount, currency: payment.currency },
    });
    return "mismatch";
  }

  let p = payment;
  if (p.status === "authorized") {
    // Covers accounts where auto-capture is off: capture the exact amount we priced
    try {
      p = await capturePayment(p.id, reg.amountMinor, reg.currency);
    } catch (err) {
      // A parallel request (webhook / auto-capture) may have captured it first: re-read the real state
      p = await fetchPayment(p.id);
      if (p.status !== "captured") throw err;
      if (!paymentMatches(reg, p)) return "mismatch";
    }
  }

  if (p.status === "captured") {
    await markPaidAndNotify(db, reg, p.id);
  }
  return p.status;
};

// ── POST /create-order ─────────────────────────────────────────────
// Validates the form, prices it from the stored event, saves the registration and opens a Razorpay order.
export const createRegistrationOrder = async (req: Request, res: Response) => {
  const b = req.body || {};
  // Honeypot: the hidden "website" field is only filled by bots
  if (typeof b.website === "string" && b.website.trim()) return fail(res, 400, "Could not process the registration.");

  if (!isRazorpayConfigured()) {
    logger.error("create-order called but RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET are not set");
    return fail(res, 503, "Online payment is not available right now. Please try again later.");
  }

  const parsed = parseRegistration(b);
  if (parsed.ok === false) return fail(res, 400, parsed.message);
  const d = parsed.data;

  const db: DataSource = res.locals.dbConnection;
  if (!db) return fail(res, 500, "Database connection failed.");

  try {
    const event = await db.getRepository(SeminarEvent).findOne({ where: { id: d.eventId } });
    if (!event) return fail(res, 404, "This seminar was not found.");
    if (event.startDate < todayYmd()) return fail(res, 400, "Registration for this seminar is closed.");

    const quote = quotePrice(event, d.participants);
    if (!Number.isSafeInteger(quote.amountMinor) || quote.amountMinor < MIN_ORDER_MINOR) {
      logger.error("Event has an invalid price for online payment", { eventId: event.id, quote });
      return fail(res, 400, "Online payment is not available for this seminar.");
    }

    const repo = db.getRepository(EventRegistration);
    const reg = await repo.save(
      repo.create({
        eventId: event.id,
        fullName: d.fullName,
        email: d.email,
        phone: d.phone,
        organisation: d.organisation,
        designation: d.designation || null,
        city: d.city,
        participants: d.participants,
        additionalParticipants: d.additionalParticipants || null,
        notes: d.notes || null,
        acceptedTerms: true,
        currency: quote.currency,
        unitPrice: quote.unitPrice,
        amountMinor: quote.amountMinor,
        pricingTier: quote.pricingTier,
        paymentStatus: PAYMENT_STATUS.CREATED,
        emailStatus: "pending",
        createdOn: new Date(),
      }),
    );
    const referenceCode = toReferenceCode(reg.id);

    let order;
    try {
      order = await createOrder({
        amount: quote.amountMinor,
        currency: quote.currency,
        receipt: referenceCode,
        notes: { registrationId: String(reg.id), eventId: event.id, participants: String(d.participants) },
      });
    // } catch (err: any) {
    //   logger.error("Razorpay order creation failed", { id: reg.id, error: err?.message, status: err?.httpStatus });
    //   await repo.update(reg.id, { paymentStatus: PAYMENT_STATUS.ORDER_FAILED }).catch(() => undefined);
    //   return fail(res, 502, "Could not start the payment. Please try again.");
    // }
    } catch (err: any) {
  console.error("========== RAZORPAY CREATE ORDER ERROR ==========");

  console.error({
    message: err?.message,
    statusCode: err?.statusCode,
    httpStatus: err?.httpStatus,
    code: err?.error?.code,
    description: err?.error?.description,
    source: err?.error?.source,
    reason: err?.error?.reason,
    stack: err?.stack,
  });

  console.error("=================================================");

  await repo.update(reg.id, {
    paymentStatus: PAYMENT_STATUS.ORDER_FAILED,
  }).catch((dbError) => {
    console.error("Registration update failed:", dbError);
  });

  return fail(res, 502, "Could not start the payment. Please try again.");
}

    // Razorpay must have created the order exactly as asked
    if (order.amount !== quote.amountMinor || order.currency !== quote.currency) {
      logger.error("Razorpay order amount mismatch", { id: reg.id, orderId: order.id });
      await repo.update(reg.id, { paymentStatus: PAYMENT_STATUS.ORDER_FAILED }).catch(() => undefined);
      return fail(res, 502, "Could not start the payment. Please try again.");
    }

    await repo.update(reg.id, { razorpayOrderId: order.id });

    return res.status(201).json({
      status: true,
      message: "Order created. Complete the payment to confirm your registration.",
      data: {
        registrationId: reg.id,
        referenceCode,
        event: { id: event.id, title: event.title },
        pricing: {
          participants: d.participants,
          pricingTier: quote.pricingTier,
          unitPrice: quote.unitPrice,
          total: quote.total,
          currency: quote.currency,
        },
        // Pass these straight to Razorpay Checkout on the frontend
        razorpay: {
          key: getPublicKeyId(),
          order_id: order.id,
          amount: order.amount,
          currency: order.currency,
          name: "NYMPH International LLP",
          description: event.title.slice(0, 255),
          prefill: { name: d.fullName, email: d.email, contact: d.phone },
          notes: { referenceCode },
        },
      },
    });
  } catch (err: any) {
    logger.error("create-order failed", { error: err?.message });
    return fail(res, 500, "Could not process the registration. Please try again.");
  }
};

// ── POST /verify-payment ───────────────────────────────────────────
// Body: { razorpay_order_id, razorpay_payment_id, razorpay_signature } from the Checkout success handler.
export const verifyRegistrationPayment = async (req: Request, res: Response) => {
  const input = parseCheckoutResponse(req.body);
  if (!input) return fail(res, 400, "Invalid payment details.");

  if (!verifyCheckoutSignature(input.orderId, input.paymentId, input.signature)) {
    logger.warn("Invalid Razorpay checkout signature", { orderId: input.orderId, paymentId: input.paymentId, ip: req.ip });
    return fail(res, 400, "Payment verification failed.");
  }

  const db: DataSource = res.locals.dbConnection;
  if (!db) return fail(res, 500, "Database connection failed.");

  try {
    const reg = await db.getRepository(EventRegistration).findOne({ where: { razorpayOrderId: input.orderId } });
    if (!reg) return fail(res, 404, "Registration not found for this payment.");
    if (reg.paymentStatus === PAYMENT_STATUS.PAID) return paidResponse(res, reg);

    // Never trust the browser alone: read the payment back from Razorpay
    const payment = await fetchPayment(input.paymentId);
    const status = await settlePayment(db, reg, payment);

    if (status === "captured") {
      const updated = await db.getRepository(EventRegistration).findOne({ where: { id: reg.id } });
      return paidResponse(res, updated ?? reg);
    }
    if (status === "mismatch") return fail(res, 400, "Payment verification failed.");
    return fail(res, 402, "Payment was not completed. Please try again.");
  } catch (err: any) {
    const status = err instanceof RazorpayApiError ? 502 : 500;
    logger.error("verify-payment failed", { orderId: input.orderId, paymentId: input.paymentId, error: err?.message });
    return fail(
      res,
      status,
      "We could not confirm your payment yet. If money was deducted, your registration will be confirmed automatically by email shortly.",
    );
  }
};

// ── GET /payment-status?orderId=order_xxx ──────────────────────────
// Lets the frontend poll when the verify call was interrupted. Returns no personal data.
export const getRegistrationPaymentStatus = async (req: Request, res: Response) => {
  const orderId = typeof req.query.orderId === "string" ? req.query.orderId : "";
  if (!/^order_[A-Za-z0-9]{6,30}$/.test(orderId)) return fail(res, 400, "Invalid order id.");

  const db: DataSource = res.locals.dbConnection;
  if (!db) return fail(res, 500, "Database connection failed.");

  try {
    const reg = await db.getRepository(EventRegistration).findOne({
      where: { razorpayOrderId: orderId },
      select: { id: true, paymentStatus: true },
    });
    if (!reg) return fail(res, 404, "Order not found.");
    return res.status(200).json({
      status: true,
      data: { referenceCode: toReferenceCode(reg.id), paymentStatus: reg.paymentStatus },
    });
  } catch (err: any) {
    logger.error("payment-status failed", { error: err?.message });
    return fail(res, 500, "Could not fetch the payment status.");
  }
};

// ── POST /webhook ──────────────────────────────────────────────────
// Razorpay server-to-server events. Confirms payments even when the user closed the browser.
// The body arrives as a raw Buffer (see index.ts) because the signature covers the exact bytes.
export const razorpayWebhook = async (req: Request, res: Response) => {
  const raw = req.body;
  if (!Buffer.isBuffer(raw) || !verifyWebhookSignature(raw, req.header("x-razorpay-signature"))) {
    logger.warn("Rejected Razorpay webhook with invalid signature", { ip: req.ip });
    return fail(res, 400, "Invalid signature.");
  }

  let evt: any;
  try {
    evt = JSON.parse(raw.toString("utf8"));
  } catch {
    return fail(res, 400, "Invalid payload.");
  }

  const db: DataSource = res.locals.dbConnection;
  if (!db) return fail(res, 500, "Database connection failed."); // non-2xx -> Razorpay retries

  const payment: RazorpayPayment | undefined = evt?.payload?.payment?.entity;
  const ack = () => res.status(200).json({ status: true });

  try {
    if (!payment?.id || !payment.order_id) return ack();

    const repo = db.getRepository(EventRegistration);
    const reg = await repo.findOne({ where: { razorpayOrderId: payment.order_id } });
    if (!reg) return ack(); // not one of our registration orders

    switch (evt.event) {
      case "payment.authorized":
      case "payment.captured":
      case "order.paid": {
        if (reg.paymentStatus === PAYMENT_STATUS.PAID) {
          if (reg.razorpayPaymentId !== payment.id && payment.status === "captured") {
            logger.error("Second captured payment on an already paid order - refund needed", {
              id: reg.id,
              orderId: payment.order_id,
              paidWith: reg.razorpayPaymentId,
              extraPayment: payment.id,
            });
          }
          return ack();
        }
        // Re-read from the API so we act on the current state (e.g. already captured by another path)
        const current = await fetchPayment(payment.id);
        await settlePayment(db, reg, current);
        return ack();
      }
      case "payment.failed": {
        await repo.update(
          { id: reg.id, paymentStatus: PAYMENT_STATUS.CREATED },
          { paymentStatus: PAYMENT_STATUS.FAILED },
        );
        logger.info("Registration payment failed", { id: reg.id, paymentId: payment.id, reason: payment.error_description });
        return ack();
      }
      default:
        return ack();
    }
  } catch (err: any) {
    logger.error("Razorpay webhook processing failed", { event: evt?.event, paymentId: payment?.id, error: err?.message });
    return fail(res, 500, "Webhook processing failed."); // Razorpay retries
  }
};

// ── POST /resend-email (admin, Bearer token) ───────────────────────
// Body: { registrationId }. Re-sends the user + admin confirmation for a PAID registration.
export const resendRegistrationEmail = async (req: Request, res: Response) => {
  const id = Number(req.body?.registrationId);
  if (!Number.isInteger(id) || id < 1) return fail(res, 400, "registrationId is required.");

  const db: DataSource = res.locals.dbConnection;
  if (!db) return fail(res, 500, "Database connection failed.");

  try {
    const repo = db.getRepository(EventRegistration);
    const reg = await repo.findOne({ where: { id } });
    if (!reg) return fail(res, 404, "Registration not found.");
    if (reg.paymentStatus !== PAYMENT_STATUS.PAID) return fail(res, 400, "Only paid registrations get a confirmation email.");

    const event = await db.getRepository(SeminarEvent).findOne({ where: { id: reg.eventId } });
    const emailStatus = await sendPaymentConfirmationEmails(reg, event);
    await repo.update(reg.id, { emailStatus });
    return res.status(emailStatus === "sent" ? 200 : 502).json({
      status: emailStatus === "sent",
      message: emailStatus === "sent" ? "Emails sent." : "Sending failed. Check the server logs for the reason.",
      data: { emailStatus },
    });
  } catch (err: any) {
    logger.error("resend-email failed", { id, error: err?.message });
    return fail(res, 500, "Could not resend the email.");
  }
};



export const checkServerIP = async (
  req: Request,
  res: Response
) => {
  try {
    const response = await axios.get("https://api.ipify.org");

    return res.status(200).json({
      success: true,
      outboundIP: response.data,
    });
  } catch (error: any) {
    console.error("IP detection failed:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to detect server IP",
    });
  }
};