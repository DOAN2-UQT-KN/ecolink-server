import { HTTP_STATUS, HttpError } from "../../constants/http-status";
import {
  OTP_MAX_PER_EMAIL,
  rateLimitDisabled,
} from "../../middleware/rate-limit.middleware";
import {
  digestsMatch,
  generateNumericOtp,
  generateOpaqueToken,
  hashOpaqueToken,
} from "../../utils/token-hash";
import { enqueueApplicationOtpEmail } from "./organization-application-notify.client";
import {
  OtpPurpose,
  organizationApplicationOtpRepository,
} from "./organization-application-otp.repository";
import { buildApplicationResumeUrl } from "./organization-application-urls";

const OTP_TTL_MS = Number(process.env.APPLICATION_OTP_TTL_MS ?? 10 * 60 * 1000);
/** After this many wrong guesses the code is burned and a new one must be requested. */
const MAX_OTP_ATTEMPTS = Number(process.env.APPLICATION_OTP_MAX_ATTEMPTS ?? 5);
/** The tracking link has to survive a slow review, so it lives far longer than the rest. */
const TRACKING_TOKEN_TTL_MS = Number(
  process.env.APPLICATION_TRACKING_TOKEN_TTL_MS ?? 180 * 24 * 60 * 60 * 1000,
);

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export class OrganizationApplicationOtpService {
  /**
   * Issues a fresh code and mails it.
   *
   * A failed send leaves **nothing** behind: the new row is deleted and previously issued
   * codes are left alone. Otherwise a mail outage would spend the applicant's three codes an
   * hour on codes they never received, locking them out of the form for an hour — which is
   * exactly the moment they most need it to work.
   *
   * When the outcome is unknown the mail may still arrive, so the new code is kept, and
   * counted, next to the earlier ones.
   */
  async requestOtp(
    rawEmail: string,
  ): Promise<{ sentAt: Date; expiresAt: Date }> {
    const email = normalizeEmail(rawEmail);

    // Two counters guard this endpoint — the middleware's in-memory one and this DB one.
    // The middleware's resets on deploy and is per-instance; this one does not.
    // The dev escape hatch has to lift both, otherwise it only half works.
    if (!rateLimitDisabled()) {
      const nextAllowedAt =
        await organizationApplicationOtpRepository.nextAllowedAt(
          email,
          OTP_MAX_PER_EMAIL,
        );
      if (nextAllowedAt) {
        throw new HttpError(
          HTTP_STATUS.TOO_MANY_REQUESTS.withMessage(
            "Too many verification codes requested for this email, try again later",
          ),
          { nextAllowedAt: nextAllowedAt.toISOString() },
        );
      }
    }

    const otp = generateNumericOtp();
    const expiresAt = new Date(Date.now() + OTP_TTL_MS);
    const issued = await organizationApplicationOtpRepository.create({
      email,
      purpose: OtpPurpose.OTP,
      codeHash: hashOpaqueToken(otp),
      expiresAt,
    });
    const linkToken = generateOpaqueToken();
    const link = await organizationApplicationOtpRepository.create({
      email,
      purpose: OtpPurpose.LINK,
      codeHash: hashOpaqueToken(linkToken),
      expiresAt,
    });

    const result = await enqueueApplicationOtpEmail({
      toEmail: email,
      otp,
      expiresInMinutes: Math.round(OTP_TTL_MS / 60000),
      applyUrl: buildApplicationResumeUrl(linkToken),
    });
    if (result.outcome !== "sent") {
      console.error(
        `[organization-application] OTP email ${result.outcome}: ${result.reason} (status ${result.status ?? "none"})`,
      );
    }
    if (result.outcome === "unknown") {
      throw new HttpError(HTTP_STATUS.EMAIL_SEND_UNCONFIRMED, {
        expiresAt: expiresAt.toISOString(),
      });
    }
    if (result.outcome === "not_sent") {
      // Telling the caller "sent" when it was not would leave them waiting for a mail that
      // never arrives, so this failure is surfaced — but only after undoing the write.
      await Promise.all(
        [issued.id, link.id].map((id) =>
          organizationApplicationOtpRepository.deleteById(id),
        ),
      ).catch((cleanupError) => {
        console.error(
          "[organization-application] failed to roll back an unsent OTP:",
          cleanupError instanceof Error ? cleanupError.message : "unknown error",
        );
      });
      throw new HttpError(
        HTTP_STATUS.SERVICE_UNAVAILABLE.withMessage(
          "Could not send the verification code, please try again",
        ),
      );
    }

    // Only now that the new code is on its way do older ones stop working; expiring them up
    // front would kill a perfectly good code sitting in the inbox whenever a send fails.
    // Only older ones, so that of two parallel requests the newest code wins whichever ends
    // last. The link row is written after its code, hence the code's time for both.
    await organizationApplicationOtpRepository.expireActiveFor(
      email,
      OtpPurpose.OTP,
      issued.createdAt,
    );
    await organizationApplicationOtpRepository.expireActiveFor(
      email,
      OtpPurpose.LINK,
      issued.createdAt,
    );

    return { sentAt: issued.createdAt, expiresAt };
  }

  /**
   * Resolves the link mailed with the code back to its address, so a closed tab does not
   * cost the applicant a fresh code. Never consumes it and grants nothing on its own — the
   * code still has to be typed.
   */
  async resolveEmailLink(
    token: string,
  ): Promise<{ email: string; sentAt: Date; expiresAt: Date }> {
    const record = await organizationApplicationOtpRepository.findActiveByHash(
      hashOpaqueToken(token.trim()),
      OtpPurpose.LINK,
    );
    if (!record) {
      throw new HttpError(
        HTTP_STATUS.OTP_INVALID.withMessage(
          "This link is invalid or has expired, please request a new code",
        ),
      );
    }
    return {
      email: record.email,
      sentAt: record.createdAt,
      expiresAt: record.expiresAt,
    };
  }

  /**
   * Checks the code and returns the proven address. The caller opens (or reopens) the draft
   * for that mailbox and hands out a tracking link, which is the credential from then on.
   */
  async verifyOtp(rawEmail: string, otp: string): Promise<string> {
    const email = normalizeEmail(rawEmail);
    const active = await organizationApplicationOtpRepository.findAllActive(
      email,
      OtpPurpose.OTP,
    );
    if (active.length === 0) {
      throw new HttpError(HTTP_STATUS.OTP_INVALID);
    }

    const live = active.filter((row) => row.attempts < MAX_OTP_ATTEMPTS);
    if (live.length === 0) {
      await organizationApplicationOtpRepository.expireActiveFor(
        email,
        OtpPurpose.OTP,
      );
      throw new HttpError(HTTP_STATUS.OTP_TOO_MANY_ATTEMPTS);
    }

    const digest = hashOpaqueToken(otp.trim());
    const match = live.find((row) => digestsMatch(row.codeHash, digest));
    if (!match) {
      // Counted against each live code, so holding several gives no extra guesses.
      await organizationApplicationOtpRepository.incrementAttempts(
        live.map((row) => row.id),
      );
      throw new HttpError(HTTP_STATUS.OTP_INVALID);
    }

    await organizationApplicationOtpRepository.markUsed(match.id);
    await organizationApplicationOtpRepository.expireActiveFor(
      email,
      OtpPurpose.OTP,
    );
    await organizationApplicationOtpRepository.expireActiveFor(
      email,
      OtpPurpose.LINK,
    );

    return email;
  }

  /**
   * Long-lived token embedded in the tracking link. Issued as soon as the OTP passes, so the
   * applicant can save a draft and come back later to finish collecting owner details.
   * Reusable on purpose: the same link is used to edit, submit, resend invitations and follow
   * the review.
   */
  async issueTrackingToken(
    rawEmail: string,
  ): Promise<{ token: string; expiresAt: Date }> {
    const email = normalizeEmail(rawEmail);
    const token = generateOpaqueToken();
    const expiresAt = new Date(Date.now() + TRACKING_TOKEN_TTL_MS);
    await organizationApplicationOtpRepository.create({
      email,
      purpose: OtpPurpose.TRACKING,
      codeHash: hashOpaqueToken(token),
      expiresAt,
    });
    return { token, expiresAt };
  }

  /** Resolves a tracking token to the mailbox it was issued for; never consumes it. */
  async resolveTrackingToken(token: string): Promise<string> {
    const record = await organizationApplicationOtpRepository.findActiveByHash(
      hashOpaqueToken(token.trim()),
      OtpPurpose.TRACKING,
    );
    if (!record) {
      throw new HttpError(HTTP_STATUS.TRACKING_TOKEN_INVALID);
    }
    return record.email;
  }
}

export const organizationApplicationOtpService =
  new OrganizationApplicationOtpService();
