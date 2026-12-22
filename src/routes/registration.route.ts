import express from "express";
import rateLimit from "express-rate-limit";
import * as registrationController from "../controllers/registration/registration.controller";
import { authorize } from "../lib/authorize";

const router = express.Router();

const limiter = (windowMinutes: number, limit: number) =>
  rateLimit({
    windowMs: windowMinutes * 60 * 1000,
    limit,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { status: false, message: "Too many requests. Please wait a few minutes and try again." },
  });

router.post("/create-order", limiter(15, 10), registrationController.createRegistrationOrder);

router.post("/verify-payment", limiter(15, 30), registrationController.verifyRegistrationPayment);

router.get("/payment-status", limiter(5, 60), registrationController.getRegistrationPaymentStatus);

router.post("/webhook", registrationController.razorpayWebhook);

router.post("/resend-email", authorize, registrationController.resendRegistrationEmail);

router.get("/check-server-ip", registrationController.checkServerIP);
export const registrationRouter = router;
