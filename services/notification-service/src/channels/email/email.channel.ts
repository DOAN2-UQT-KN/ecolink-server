import { NotificationType } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import {
  KINDS_ALLOWING_DIRECT_TO_EMAIL,
  allowsDirectToEmail,
} from "../../modules/notification/direct-email-kinds";
import { fetchUserEmailById } from "../../lib/identity-user.client";
import { notificationTemplateEngine } from "../../modules/templates/notification-template.engine";
import type {
  ChannelDeliveryResult,
  NotificationChannelStrategy,
} from "../notification-channel.strategy";
import type { SendNotificationJobPayload } from "../../queue/notification-job.types";
import { emailService } from "./email.service";

class EmailNotificationChannel implements NotificationChannelStrategy {
  readonly prismaType = NotificationType.EMAIL;

  supports(apiType: string): boolean {
    return apiType.toLowerCase() === "email";
  }

  /** Renders and sends without storing anything. */
  async send(
    job: SendNotificationJobPayload,
    normalizedPayload: Record<string, string>,
  ) {
    const directTo = normalizedPayload.toEmail?.trim();
    let toEmail: string;
    if (directTo) {
      if (!allowsDirectToEmail(job.kind)) {
        throw new Error(
          `payload.toEmail is not supported for ${job.kind}; it is limited to ${[
            ...KINDS_ALLOWING_DIRECT_TO_EMAIL,
          ].join(", ")}`,
        );
      }
      toEmail = directTo;
    } else {
      if (!job.userId) {
        throw new Error("userId is required for email notifications");
      }
      toEmail = await fetchUserEmailById(job.userId);
    }

    const locale =
      normalizedPayload.locale?.toLowerCase() === "vi" ? "vi" : "en";

    const rendered = notificationTemplateEngine.renderForDelivery(
      job.kind,
      NotificationType.EMAIL,
      normalizedPayload,
      locale,
    );

    const sendResult = await emailService.sendNotificationMail({
      kind: job.kind,
      to: toEmail,
      subject: rendered.emailSubject || rendered.title,
      text: rendered.body,
      html: rendered.htmlBody || rendered.body,
    });

    return { rendered, sendResult };
  }

  async deliver(
    job: SendNotificationJobPayload,
    normalizedPayload: Record<string, string>,
  ): Promise<ChannelDeliveryResult> {
    const { rendered, sendResult } = await this.send(job, normalizedPayload);

    const notification = await prisma.notification.create({
      data: {
        userId: job.userId ?? null,
        type: NotificationType.EMAIL,
        kind: job.kind,
        title: rendered.title,
        body: rendered.body,
        htmlBody: rendered.htmlBody ?? null,
        payload: normalizedPayload as object,
        readAt: null,
      },
    });

    return {
      notification,
      emailSent: sendResult.sent,
      ...(sendResult.skippedReason && {
        emailSkippedReason: sendResult.skippedReason,
      }),
    };
  }
}

export const emailNotificationChannel = new EmailNotificationChannel();
