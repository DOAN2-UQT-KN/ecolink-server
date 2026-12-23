import "./tracer";
import "dotenv/config";
import express, { Application } from "express";
import path from "path";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import { mountOpenApi, routeModulesFrom } from "@da2/express-swagger";
import { OPENAPI_ROUTE_MODELS } from "./openapi/route-models";
import reportRoutes from "./modules/report/report.routes";
import campaignRoutes from "./modules/campaign/campaign.routes";
import sosRoutes from "./modules/sos/sos.routes";
import voteRoutes from "./modules/vote/vote.routes";
import savedResourceRoutes from "./modules/saved_resource/saved_resource.routes";
import organizationRoutes from "./modules/organization/organization.routes";
import organizationInvitationRoutes from "./modules/organization/organization-invitation.routes";
import organizationApplicationRoutes from "./modules/organization_application/organization-application.routes";
import organizationApplicationAdminRoutes from "./modules/organization_application/organization-application-admin.routes";
import adminMediaRoutes from "./modules/admin_media/admin-media.routes";
import gridCellAdminRoutes from "./modules/grid_cell/grid-cell-admin.routes";
import riskSiteRoutes, { adminRiskSiteRouter } from "./modules/risk_site/risk-site.routes";
import feedRoutes from "./modules/feed/feed.routes";
import areaRoutes from "./modules/area/area.routes";
import publicAreaRoutes from "./modules/area/public-area.routes";
import { errorHandler } from "./middleware/error.middleware";
import {
  camelCaseRequestBody,
  snakeCaseResponseBody,
} from "./middleware/case-transform.middleware";
import internalRoutes from "./internal/internal.routes";
import "./worker";

const app: Application = express();
const PORT = Number(process.env.PORT) || 3001;
const swaggerRouteFiles = routeModulesFrom(__dirname, [
  "modules/report/report.routes",
  "modules/campaign/campaign.routes",
  "modules/sos/sos.routes",
  "modules/vote/vote.routes",
  "modules/saved_resource/saved_resource.routes",
  "modules/organization/organization.routes",
  "modules/organization_application/organization-application.routes",
  "modules/organization_application/organization-application-admin.routes",
  "modules/admin_media/admin-media.routes",
  "modules/grid_cell/grid-cell-admin.routes",
  "modules/risk_site/risk-site.routes",
  "modules/area/area.routes",
  "modules/area/public-area.routes",
]);

// Middleware
app.use(
  helmet({
    contentSecurityPolicy: false,
  }),
);

mountOpenApi(app, {
  title: "Incident service",
  description: "Reports and campaigns",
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
app.use(camelCaseRequestBody);
app.use(snakeCaseResponseBody);

// Health check endpoint
app.get("/health", (_req, res) => {
  res.status(200).json({ status: "ok", service: "incident-service" });
});

// Routes
app.use("/api/v1/reports", reportRoutes);
app.use("/api/v1/campaigns", campaignRoutes);
app.use("/api/v1/sos", sosRoutes);
app.use("/api/v1/incident/votes", voteRoutes);
app.use("/incident/saved-resources", savedResourceRoutes);
app.use("/api/v1/organizations", organizationRoutes);
app.use("/api/v1/organization-invitations", organizationInvitationRoutes);
app.use("/api/v1/organization-applications", organizationApplicationRoutes);
app.use(
  "/api/v1/admin/organization-applications",
  organizationApplicationAdminRoutes,
);
app.use("/api/v1/admin/media", adminMediaRoutes);
app.use("/api/v1/admin/grid-cells", gridCellAdminRoutes);
app.use("/api/v1/risk-sites", riskSiteRoutes);
app.use("/api/v1/feed", feedRoutes);
app.use("/api/v1/admin/risk-sites", adminRiskSiteRouter);
app.use("/api/v1/admin/areas", areaRoutes);
app.use("/api/v1/areas", publicAreaRoutes);
app.use("/internal/v1", internalRoutes);

// Error handling
app.use(errorHandler);

// Express 4 does not catch rejected async handlers, and Node exits on them: a short database outage stopped the service.
// shortcut: the failed request gets no answer, move to Express 5 (or wrap the handlers) to send a 500.
process.on("unhandledRejection", (reason) => {
  // Not the whole object: an axios error carries the internal API key and the request body.
  console.error("Unhandled rejection:", reason instanceof Error ? reason.stack : "unknown error");
});

// Bind all interfaces so Kubernetes http probes (pod IPv4) reach the server.
app.listen(PORT, "0.0.0.0", () => {
  console.log(`🚀 Incident service running on port ${PORT}`);
  console.log(`📝 Environment: ${process.env.NODE_ENV || "development"}`);
});

export default app;
