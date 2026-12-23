import { PrismaClient } from "@prisma/client";
import prisma from "../../config/prisma.client";

/** What a row in `organization_application_otps` is for. */
export const OtpPurpose = {
  /** 6-digit code mailed to the address the applicant claims to own. */
  OTP: "OTP",
  /**
   * Long-lived token in the tracking link. Unlike the other two it is not single-use — the
   * applicant follows the same link repeatedly while the review runs.
   */
  TRACKING: "TRACKING",
  /**
   * Opaque token in the "continue your application" link mailed alongside the code. It only
   * reveals which address the code went to, so the form can reopen with the email locked;
   * the code itself still has to be typed. Lives exactly as long as the code it travels with.
   */
  LINK: "LINK",
} as const;

export type OtpPurposeValue = (typeof OtpPurpose)[keyof typeof OtpPurpose];

export class OrganizationApplicationOtpRepository {
  private prisma: PrismaClient;

  constructor() {
    this.prisma = prisma;
  }

  async create(data: {
    email: string;
    purpose: OtpPurposeValue;
    codeHash: string;
    expiresAt: Date;
  }) {
    return this.prisma.organizationApplicationOtp.create({
      data: {
        email: data.email,
        purpose: data.purpose,
        codeHash: data.codeHash,
        expiresAt: data.expiresAt,
      },
    });
  }

  /**
   * Burns every still-usable row of a purpose for one address, so an older mail in the inbox
   * stops working. `createdBefore` spares the code just sent and any requested after it.
   */
  async expireActiveFor(
    email: string,
    purpose: OtpPurposeValue,
    createdBefore?: Date,
  ) {
    return this.prisma.organizationApplicationOtp.updateMany({
      where: {
        email,
        purpose,
        usedAt: null,
        expiresAt: { gt: new Date() },
        ...(createdBefore ? { createdAt: { lt: createdBefore } } : {}),
      },
      data: { expiresAt: new Date() },
    });
  }

  /**
   * Removes a row outright. Used when a code was written but never reached the applicant —
   * leaving it behind would consume their hourly budget for a code they never received.
   */
  async deleteById(id: string) {
    return this.prisma.organizationApplicationOtp.delete({ where: { id } });
  }

  /** Every unused, unexpired row: a send with an unknown outcome leaves several usable. */
  async findAllActive(email: string, purpose: OtpPurposeValue) {
    return this.prisma.organizationApplicationOtp.findMany({
      where: { email, purpose, usedAt: null, expiresAt: { gt: new Date() } },
    });
  }

  async findActiveByHash(codeHash: string, purpose: OtpPurposeValue) {
    return this.prisma.organizationApplicationOtp.findFirst({
      where: { codeHash, purpose, usedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: "desc" },
    });
  }

  async incrementAttempts(ids: string[]) {
    return this.prisma.organizationApplicationOtp.updateMany({
      where: { id: { in: ids } },
      data: { attempts: { increment: 1 } },
    });
  }

  async markUsed(id: string) {
    return this.prisma.organizationApplicationOtp.update({
      where: { id },
      data: { usedAt: new Date() },
    });
  }

  /**
   * When an address that used its `max` codes an hour may ask again: one hour after its
   * `max`-th newest code. Null while it is under the limit.
   */
  async nextAllowedAt(email: string, max: number): Promise<Date | null> {
    const hourMs = 60 * 60 * 1000;
    const row = await this.prisma.organizationApplicationOtp.findFirst({
      where: {
        email,
        purpose: OtpPurpose.OTP,
        createdAt: { gte: new Date(Date.now() - hourMs) },
      },
      orderBy: { createdAt: "desc" },
      skip: max - 1,
    });
    return row && new Date(row.createdAt.getTime() + hourMs);
  }
}

export const organizationApplicationOtpRepository =
  new OrganizationApplicationOtpRepository();
