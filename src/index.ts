import "reflect-metadata";
import express, { Request, Response } from "express";
import helmet from "helmet";
import morgan from "morgan";
import cors from "cors";
import http from "http";
import "../env";
import { initRoutes } from "./routes";
import { databaseMiddleware } from "./middlewares/databaseMiddleware";
import logger from "./logger";
import requestLogger from "./middlewares/requestLogger";
import { INTERNAL_SERVER_ERROR } from "./constants/general";
import { API_PREFIX, CURRENT_VERSION, ROUTE_MEDIATOR } from "./constants/api-version";
import { isRazorpayConfigured, isWebhookConfigured } from "./services/razorpay.service";

const app = express();
const PORT = process.env.PORT;
const IS_PRODUCTION = process.env.NODE_ENV === "production";

app.set("trust proxy", Number(process.env.TRUST_PROXY_HOPS ?? 1));

const corsOrigins = (process.env.CORS_ORIGINS || "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

const corsOptions = {
  origin: corsOrigins.length ? corsOrigins : '*',
  methods: ["GET", "POST", "PUT", "DELETE", "PATCH"], // Allowed HTTP methods
  allowedHeaders: ["Content-Type", "Authorization"], // Allowed headers
  credentials: corsOrigins.length > 0, // Allow cookies only for explicit origins
};

if (!corsOrigins.length && IS_PRODUCTION) {
  console.warn("CORS_ORIGINS is empty: any website can call this API. Set it to your frontend domain(s).");
}
if (!isRazorpayConfigured()) console.warn("RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET are not set: payments are disabled.");
if (!isWebhookConfigured()) console.warn("RAZORPAY_WEBHOOK_SECRET is not set: Razorpay webhooks will be rejected.");

app.use(cors(corsOptions));
app.use(helmet());
app.use(morgan("common"));
app.use(
  `${API_PREFIX}${CURRENT_VERSION}${ROUTE_MEDIATOR}/registration/webhook`,
  express.raw({ type: "*/*", limit: "1mb" })
);
app.use(express.urlencoded({ extended: false, limit: "20kb" }));
app.use(express.json({ limit: "20kb" }));
app.use(requestLogger); // log all incoming requests

app.get("/", async (req: Request, res: Response) => {
  res.json({
    status: true,
    message: "EVENTS PROJECT WORK PERFECT",
  });
});
// Database Middleware
app.use(databaseMiddleware);

// Initialize Routes
initRoutes(app);

// To maintain error logs (Error Logging Middleware - must stay after the routes)
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  logger.error(`Error in ${req.method} ${req.url} - ${err.message}`, { stack: err.stack });

  if (err.type === "entity.parse.failed") {
    return res.status(400).json({ status: false, message: "Invalid JSON body" });
  }
  if (err.type === "entity.too.large") {
    return res.status(413).json({ status: false, message: "Request body too large" });
  }
  res.status(500).json({ status: false, message: INTERNAL_SERVER_ERROR });
});

const server = http.createServer(app);

const onServerStart = (): void => {
  const ENVIRONMENT = process.env.NODE_ENV || "development";
  console.log(`Server Listening On Port ${PORT}, ENVIRONMENT=${ENVIRONMENT}`);
};

const startServer = async (): Promise<void> => {
  try {
    server.listen(PORT, onServerStart);
  } catch (error) {
    console.error(
      "Failed to start the server:",
      (error as Error).message
    );
    process.exit(1);
  }
};

startServer();
