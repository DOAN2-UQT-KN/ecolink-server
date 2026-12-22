import { Prisma } from "@prisma/client";
import { Router } from "express";
import { body, param, validationResult } from "express-validator";
import { HTTP_STATUS, sendError, sendSuccess } from "../constants/http-status";
import { requireInternalIdentityApiKey } from "../middleware/internal-identity-auth.middleware";
import { authService } from "../modules/auth/auth.service";
import { userService } from "../modules/user/user.service";
import { userRepository } from "../modules/user/user.repository";

const router = Router();

router.use(requireInternalIdentityApiKey);

/**
 * Incident-service: issue opaque token for organization contact email link.
 */
router.post(
  "/organization-contact-email/tokens",
  body("organizationId").isUUID("loose"),
  body("contactEmail").isEmail(),
  body("ownerUserId").isUUID("loose"),
  async (req, res): Promise<void> => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      sendError(res, HTTP_STATUS.VALIDATION_ERROR, { errors: errors.array() });
      return;
    }

    const { organizationId, contactEmail, ownerUserId } = req.body as {
      organizationId: string;
      contactEmail: string;
      ownerUserId: string;
    };

    try {
      const token = await authService.createOrganizationContactEmailToken({
        organizationId,
        contactEmail,
        ownerUserId,
      });
      sendSuccess(res, HTTP_STATUS.CREATED, { token });
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Failed to create token";
      if (msg.includes("Owner user not found")) {
        sendError(res, HTTP_STATUS.BAD_REQUEST.withMessage(msg));
        return;
      }
      console.error("Internal organization contact email token error:", e);
      sendError(res, HTTP_STATUS.INTERNAL_SERVER_ERROR);
    }
  },
);

function toOwnerLookupRow(user: {
  id: string;
  email: string;
  name: string;
  status: number;
  createdAt: Date;
}) {
  return {
    id: user.id,
    email: user.email.toLowerCase(),
    name: user.name,
    status: user.status,
    createdAt: user.createdAt,
  };
}

/**
 * Incident-service: which of these emails already have an account, and in what state.
 * Used to block suspended owners before any confirmation email goes out, and to show the
 * reviewer who already had an account.
 */
router.post(
  "/users/lookup-by-emails",
  body("emails").isArray({ min: 1, max: 20 }),
  body("emails.*").isEmail(),
  async (req, res): Promise<void> => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      sendError(res, HTTP_STATUS.VALIDATION_ERROR, { errors: errors.array() });
      return;
    }
    try {
      const users = await authService.lookupUsersByEmails(
        (req.body as { emails: string[] }).emails,
      );
      sendSuccess(res, HTTP_STATUS.OK, { users: users.map(toOwnerLookupRow) });
    } catch (e) {
      console.error("Internal users lookup-by-emails error:", e);
      sendError(res, HTTP_STATUS.INTERNAL_SERVER_ERROR);
    }
  },
);

/**
 * Incident-service: accounts by id with email and status (invitations, owner proposals).
 */
router.post(
  "/users/lookup-by-ids",
  body("ids").isArray({ min: 1, max: 50 }),
  body("ids.*").isUUID("loose"),
  async (req, res): Promise<void> => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      sendError(res, HTTP_STATUS.VALIDATION_ERROR, { errors: errors.array() });
      return;
    }
    try {
      const users = await userRepository.findByIds((req.body as { ids: string[] }).ids);
      sendSuccess(res, HTTP_STATUS.OK, {
        users: users.map((u) => ({ ...toOwnerLookupRow(u), avatar: u.avatar })),
      });
    } catch (e) {
      console.error("Internal users lookup-by-ids error:", e);
      sendError(res, HTTP_STATUS.INTERNAL_SERVER_ERROR);
    }
  },
);

/**
 * Incident-service: people matching `q` (email or name) for the member / owner pickers.
 * Returns full emails; incident-service decides whether to mask them for the caller.
 */
router.post(
  "/users/search",
  body("q").isString().isLength({ min: 2, max: 100 }),
  body("limit").optional().isInt({ min: 1, max: 20 }).toInt(),
  async (req, res): Promise<void> => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      sendError(res, HTTP_STATUS.VALIDATION_ERROR, { errors: errors.array() });
      return;
    }
    try {
      const { q, limit } = req.body as { q: string; limit?: number };
      const users = await userRepository.searchActive(q, limit ?? 10);
      sendSuccess(res, HTTP_STATUS.OK, {
        users: users.map((u) => ({ ...toOwnerLookupRow(u), avatar: u.avatar })),
      });
    } catch (e) {
      console.error("Internal users search error:", e);
      sendError(res, HTTP_STATUS.INTERNAL_SERVER_ERROR);
    }
  },
);

/**
 * Incident-service, on approving an organization application: find or create one person
 * account per owner email. New accounts are PENDING_ACTIVATION with no password. Idempotent.
 */
router.post(
  "/users/ensure",
  body("users").isArray({ min: 1, max: 20 }),
  body("users.*.email").isEmail(),
  body("users.*.fullName").isString().isLength({ max: 200 }),
  async (req, res): Promise<void> => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      sendError(res, HTTP_STATUS.VALIDATION_ERROR, { errors: errors.array() });
      return;
    }
    try {
      const users = await authService.ensureUsersForOwners(
        (req.body as { users: { email: string; fullName: string }[] }).users,
      );
      sendSuccess(res, HTTP_STATUS.OK, { users: users.map(toOwnerLookupRow) });
    } catch (e) {
      console.error("Internal users ensure error:", e);
      sendError(res, HTTP_STATUS.INTERNAL_SERVER_ERROR);
    }
  },
);

/**
 * Incident-service: fresh 72-hour activation link for a PENDING_ACTIVATION user.
 * `activation_token` is null when the account is already active.
 */
router.post(
  "/users/:id/activation-token",
  param("id").isUUID("loose"),
  async (req, res): Promise<void> => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      sendError(res, HTTP_STATUS.VALIDATION_ERROR, { errors: errors.array() });
      return;
    }
    try {
      const activationToken = await authService.issueActivationToken(
        String(req.params?.id),
      );
      sendSuccess(res, HTTP_STATUS.OK, {
        activationToken,
        expiresInHours: authService.activationTtlHours(),
      });
    } catch (e) {
      console.error("Internal activation-token error:", e);
      sendError(res, HTTP_STATUS.INTERNAL_SERVER_ERROR);
    }
  },
);

/**
 * Incident-service: validate link token, consume it, return org + email for incident DB update.
 */
router.post(
  "/organization-contact-email/tokens/verify",
  body("token").isString().notEmpty(),
  async (req, res): Promise<void> => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      sendError(res, HTTP_STATUS.VALIDATION_ERROR, { errors: errors.array() });
      return;
    }

    const token = String((req.body as { token?: string }).token ?? "").trim();
    try {
      const result =
        await authService.verifyAndConsumeOrganizationContactEmailToken(token);
      if (!result) {
        sendError(
          res,
          HTTP_STATUS.NOT_FOUND.withMessage("Invalid or expired token"),
        );
        return;
      }
      sendSuccess(res, HTTP_STATUS.OK, result);
    } catch (e) {
      console.error("Internal organization contact email verify error:", e);
      sendError(res, HTTP_STATUS.INTERNAL_SERVER_ERROR);
    }
  },
);

/**
 * Incident-service (and peers): batch-load users by id for denormalized responses (e.g. org owner).
 */
/**
 * Incident-service: user ids whose saved location is within `radiusMeters` of the point.
 */
router.post(
  "/users/nearby-ids",
  body("latitude").isFloat({ min: -90, max: 90 }),
  body("longitude").isFloat({ min: -180, max: 180 }),
  body("radiusMeters")
    .optional()
    .isFloat({ min: 1, max: 200_000 })
    .withMessage("radiusMeters must be between 1 and 200000"),
  body("excludeUserIds").optional().isArray({ max: 500 }),
  body("excludeUserIds.*").optional().isUUID("loose"),
  async (req, res): Promise<void> => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      sendError(res, HTTP_STATUS.VALIDATION_ERROR, { errors: errors.array() });
      return;
    }

    const body = req.body as {
      latitude: number;
      longitude: number;
      radiusMeters?: number;
      excludeUserIds?: string[];
    };
    const radiusMeters = body.radiusMeters ?? 5000;
    const excludeUserIds = body.excludeUserIds ?? [];

    try {
      const userIds = await userService.findUserIdsNearPointForInternal({
        latitude: body.latitude,
        longitude: body.longitude,
        radiusMeters,
        excludeUserIds,
      });
      sendSuccess(res, HTTP_STATUS.OK, { userIds });
    } catch (error) {
      console.error("Internal users nearby-ids error:", error);
      sendError(res, HTTP_STATUS.INTERNAL_SERVER_ERROR);
    }
  },
);

/** For requests about residents: never the error object, which can carry ids or positions. */
function logMessageOnly(label: string, error: unknown): void {
  // A Prisma validation message quotes the query arguments, so only its name is safe.
  const message =
    error instanceof Prisma.PrismaClientValidationError
      ? error.name
      : error instanceof Error
        ? error.message
        : "Unknown error";
  console.error(label, HTTP_STATUS.INTERNAL_SERVER_ERROR.status, message);
}

const isCoordinate = (value: unknown, max: number): boolean =>
  typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= max;

function isPolygonList(value: unknown): value is [number, number][][] {
  return (
    Array.isArray(value) &&
    value.length >= 1 &&
    value.length <= 20 &&
    value.every(
      (ring) =>
        Array.isArray(ring) &&
        ring.length >= 4 &&
        ring.length <= 3000 &&
        ring.every(
          (point) =>
            Array.isArray(point) &&
            point.length === 2 &&
            isCoordinate(point[0], 180) &&
            isCoordinate(point[1], 90),
        ),
    )
  );
}

/**
 * Incident-service: ids of active users whose saved location is inside any of the polygons
 * (closed outer rings of [lng, lat]). Checked by hand: express-validator errors echo the value.
 */
router.post("/users/ids-in-polygons", async (req, res): Promise<void> => {
  const { polygons } = req.body as { polygons?: unknown };
  if (!isPolygonList(polygons)) {
    sendError(res, HTTP_STATUS.VALIDATION_ERROR);
    return;
  }
  try {
    const userIds = await userService.findUserIdsInPolygonsForInternal(polygons);
    sendSuccess(res, HTTP_STATUS.OK, { userIds });
  } catch (error) {
    logMessageOnly("Internal users ids-in-polygons error:", error);
    sendError(res, HTTP_STATUS.INTERNAL_SERVER_ERROR);
  }
});

/**
 * Incident-service: all users with Haversine distance (m) from a point (debug on campaign create).
 */
router.post(
  "/users/distance-from-point",
  body("latitude").isFloat({ min: -90, max: 90 }),
  body("longitude").isFloat({ min: -180, max: 180 }),
  async (req, res): Promise<void> => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      sendError(res, HTTP_STATUS.VALIDATION_ERROR, { errors: errors.array() });
      return;
    }

    const body = req.body as { latitude: number; longitude: number };

    try {
      const users = await userService.findUsersWithDistanceFromPointForInternal({
        latitude: body.latitude,
        longitude: body.longitude,
      });
      sendSuccess(res, HTTP_STATUS.OK, { users });
    } catch (error) {
      console.error("Internal users distance-from-point error:", error);
      sendError(res, HTTP_STATUS.INTERNAL_SERVER_ERROR);
    }
  },
);

/** Metres between two WGS84 points (Haversine). */
function distanceMeters(
  a: { latitude: number; longitude: number },
  b: { latitude: number; longitude: number },
): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLng = toRad(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
}

/**
 * Incident-service, result verification: what a vote's weight depends on. The account's age,
 * whether its email is verified, and how far its saved location is from the trash point
 * (null without a saved location). SOS uses the same profile: verified email and phone number.
 */
router.post(
  "/users/vote-profile",
  body("userId").isUUID("loose"),
  body("latitude").isFloat({ min: -90, max: 90 }),
  body("longitude").isFloat({ min: -180, max: 180 }),
  async (req, res): Promise<void> => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      sendError(res, HTTP_STATUS.VALIDATION_ERROR, { errors: errors.array() });
      return;
    }
    const { userId, latitude, longitude } = req.body as {
      userId: string;
      latitude: number;
      longitude: number;
    };
    try {
      const user = await userRepository.findById(userId);
      if (!user) {
        sendError(res, HTTP_STATUS.NOT_FOUND.withMessage("User not found"));
        return;
      }
      const savedLocationDistanceM =
        user.latitude != null && user.longitude != null
          ? Math.round(
              distanceMeters(
                { latitude: Number(latitude), longitude: Number(longitude) },
                { latitude: user.latitude, longitude: user.longitude },
              ),
            )
          : null;
      sendSuccess(res, HTTP_STATUS.OK, {
        createdAt: user.createdAt,
        emailVerified: user.emailVerified,
        savedLocationDistanceM,
        phoneNumber: user.phoneNumber ?? null,
      });
    } catch (error) {
      console.error("Internal users vote-profile error:", error);
      sendError(res, HTTP_STATUS.INTERNAL_SERVER_ERROR);
    }
  },
);

router.post(
  "/users/by-ids",
  body("ids").isArray({ min: 1, max: 100 }),
  body("ids.*").isUUID("loose"),
  async (req, res): Promise<void> => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      sendError(res, HTTP_STATUS.VALIDATION_ERROR, { errors: errors.array() });
      return;
    }

    const ids = (req.body as { ids: string[] }).ids;
    try {
      const users = await userService.getUsersByIds(ids);
      sendSuccess(res, HTTP_STATUS.OK, { users });
    } catch (error) {
      console.error("Internal users by-ids error:", error);
      sendError(res, HTTP_STATUS.INTERNAL_SERVER_ERROR);
    }
  },
);

/**
 * Incident-service: filter user ids that opted in for a notification kind. `activeOnly` also
 * drops unknown, deleted and non-active accounts.
 */
router.post(
  "/users/notification-prefs/filter",
  body("userIds").isArray({ min: 1, max: 500 }),
  body("userIds.*").isUUID("loose"),
  body("kind").isString().notEmpty(),
  body("activeOnly").optional().isBoolean({ strict: true }),
  async (req, res): Promise<void> => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      sendError(res, HTTP_STATUS.VALIDATION_ERROR, { errors: errors.array() });
      return;
    }

    const { userIds, kind, activeOnly } = req.body as {
      userIds: string[];
      kind: string;
      activeOnly?: boolean;
    };

    try {
      const enabledUserIds = await userService.filterUserIdsForNotificationKind({
        userIds,
        kind,
        activeOnly,
      });
      sendSuccess(res, HTTP_STATUS.OK, { userIds: enabledUserIds });
    } catch (error) {
      logMessageOnly("Internal notification-prefs filter error:", error);
      sendError(res, HTTP_STATUS.INTERNAL_SERVER_ERROR);
    }
  },
);

router.get(
  "/users/:id/email",
  param("id").isUUID("loose"),
  async (req, res): Promise<void> => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      sendError(res, HTTP_STATUS.VALIDATION_ERROR, { errors: errors.array() });
      return;
    }

    try {
      const userId = req.params?.id;
      if (!userId) {
        sendError(res, HTTP_STATUS.BAD_REQUEST.withMessage("Missing user id"));
        return;
      }
      const email = await userService.getUserEmailById(userId);
      if (!email) {
        sendError(res, HTTP_STATUS.NOT_FOUND.withMessage("User not found"));
        return;
      }
      sendSuccess(res, HTTP_STATUS.OK, { email });
    } catch (error) {
      console.error("Internal user email error:", error);
      sendError(res, HTTP_STATUS.INTERNAL_SERVER_ERROR);
    }
  },
);

export default router;
