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
import trainingDataAdminRoutes from "./modules/training_data/training-data-admin.routes";
import { adminTrainingRunRouter, trainingJobRouter } from "./modules/training_run/training-run.routes";
import riskSiteRoutes, { adminRiskSiteRouter } from "./modules/risk_site/risk-site.routes";
import recontaminationRoutes from "./modules/recontamination/recontamination.routes";
import feedRoutes from "./modules/feed/feed.routes";
import { errorHandler } from "./middleware/error.middleware";
import {
  camelCaseRequestBody,
  camelCaseRequestQuery,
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
  "modules/training_data/training-data-admin.routes",
  "modules/training_run/training-run.routes",
  "modules/risk_site/risk-site.routes",
  "modules/recontamination/recontamination.routes",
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
// A training result carries the new score of every map cell (~400 KB); the default limit is 100 KB.
app.use("/api/v1/training-runs", express.json({ limit: "1mb" }));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());
app.use(camelCaseRequestBody);
app.use(camelCaseRequestQuery);
app.use(snakeCaseResponseBody);

// Health check endpoint
app.get("/health", (_req, res) => {
  res.status(200).json({ status: "ok", service: "incident-service" });
});

// Routes
app.use("/api/v1/reports", reportRoutes);
app.use("/api/v1/campaigns", campaignRoutes);
app.use("/api/v1/campaigns", recontaminationRoutes);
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
app.use("/api/v1/admin/training-data", trainingDataAdminRoutes);
app.use("/api/v1/admin/training-runs", adminTrainingRunRouter);
app.use("/api/v1/training-runs", trainingJobRouter);
app.use("/api/v1/risk-sites", riskSiteRoutes);
app.use("/api/v1/feed", feedRoutes);
app.use("/api/v1/admin/risk-sites", adminRiskSiteRouter);
app.use("/internal/v1", internalRoutes);

// Error handling
app.use(errorHandler);

// Bind all interfaces so Kubernetes http probes (pod IPv4) reach the server.
app.listen(PORT, "0.0.0.0", () => {
  console.log(`🚀 Incident service running on port ${PORT}`);
  console.log(`📝 Environment: ${process.env.NODE_ENV || "development"}`);
});

export default app;
