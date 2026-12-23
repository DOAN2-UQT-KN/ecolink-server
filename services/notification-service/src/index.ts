import "./tracer";
import "dotenv/config";
import express, { Application } from "express";
import path from "path";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import { mountOpenApi, routeModulesFrom } from "@da2/express-swagger";
import { OPENAPI_ROUTE_MODELS } from "./openapi/route-models";
import notificationRoutes from "./modules/notification/notification.routes";
import { errorHandler } from "./middleware/error.middleware";
import "./worker";

const app: Application = express();
const PORT = Number(process.env.PORT) || 3003;

const swaggerRouteFiles = routeModulesFrom(__dirname, [
  "modules/notification/notification.routes",
]);

app.use(
  helmet({
    contentSecurityPolicy: false,
  }),
);

mountOpenApi(app, {
  title: "Notification service",
  description:
    "Enqueue notification jobs (SQS); worker delivers email and in-app notifications using Handlebars templates",
  serverUrl: process.env.SWAGGER_SERVER_URL || `http://localhost:${PORT}`,
  routeFiles: swaggerRouteFiles,
  typescript: {
    projectRoot: path.join(__dirname, ".."),
    tsconfigPath: path.join(__dirname, "..", "tsconfig.json"),
    routeModels: OPENAPI_ROUTE_MODELS,
  },
});

app.use(
  cors({
    origin: process.env.CORS_ORIGIN || "*",
    credentials: true,
  }),
);
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

app.get("/health", (_req, res) => {
  res.status(200).json({ status: "ok", service: "notification-service" });
});

app.use("/api/v1/notifications", notificationRoutes);

app.use(errorHandler);

// Express 4 does not catch rejected async handlers, and Node exits on them: a short database outage stopped the service.
// shortcut: the failed request gets no answer, move to Express 5 (or wrap the handlers) to send a 500.
process.on("unhandledRejection", (reason) => {
  // Not the whole object: an axios error carries the internal API key and the request body.
  console.error("Unhandled rejection:", reason instanceof Error ? reason.stack : "unknown error");
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`Notification service running on port ${PORT}`);
  console.log(`Environment: ${process.env.NODE_ENV || "development"}`);
});

export default app;
