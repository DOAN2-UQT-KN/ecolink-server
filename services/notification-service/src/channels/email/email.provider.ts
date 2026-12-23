import { NotificationKind } from "@prisma/client";
import nodemailer from "nodemailer";

let transporter: nodemailer.Transporter | null = null;

export interface EmailMessage {
  kind: NotificationKind;
  to: string;
  subject: string;
  text: string;
  html: string;
}

/** Holds no server text, address or content, so it is safe to log. */
export class EmailSendError extends Error {
  constructor(
    /** True when the mail server may have accepted the email. */
    readonly unconfirmed: boolean,
    readonly code?: string,
    readonly responseCode?: number,
  ) {
    super("Email send failed");
  }
}

function smtpOptions(host: string) {
  const portEnv = process.env.SMTP_PORT;
  const port = portEnv ? Number(portEnv) : 587;
  return {
    host,
    port: Number.isFinite(port) && port > 0 ? port : 587,
    secure: process.env.SMTP_SECURE === "true",
    auth:
      process.env.SMTP_USER && process.env.SMTP_PASS
        ? {
            user: process.env.SMTP_USER,
            pass: process.env.SMTP_PASS,
          }
        : undefined,
  };
}

function getTransporter(host: string): nodemailer.Transporter {
  if (!transporter) {
    transporter = nodemailer.createTransport(smtpOptions(host));
  }

  return transporter;
}

/** Sends with short limits and throws `EmailSendError`, unconfirmed unless surely not sent. */
async function sendOtp(
  host: string,
  mail: nodemailer.SendMailOptions,
): Promise<void> {
  // nodemailer errors do not say how far the session got; its log entries do.
  let greeted = false;
  let sending = false;
  const track = (entry: { tnx?: string }) => {
    greeted ||= entry.tnx === "server";
    sending ||= entry.tnx === "send";
  };

  try {
    await nodemailer
      .createTransport({
        ...smtpOptions(host),
        dnsTimeout: 5_000,
        connectionTimeout: 8_000,
        greetingTimeout: 8_000,
        socketTimeout: 8_000,
        transactionLog: true,
        logger: {
          level: () => undefined,
          trace: track,
          debug: track,
          info: track,
          warn: track,
          error: track,
          fatal: track,
        },
      })
      .sendMail(mail);
  } catch (e) {
    const { code, responseCode, syscall } = e as {
      code?: string;
      responseCode?: number;
      syscall?: string;
    };
    const refused =
      responseCode !== undefined && responseCode >= 400 && responseCode < 600;
    // nodemailer reports a bad certificate as ESOCKET; only network errors have a syscall.
    const tlsFailed =
      !sending && (code === "ETLS" || (code === "ESOCKET" && !syscall));
    throw new EmailSendError(
      greeted && !refused && !tlsFailed,
      code,
      responseCode,
    );
  }
}

export class EmailProvider {
  async send(
    params: EmailMessage,
  ): Promise<{ sent: boolean; skippedReason?: string }> {
    const from =
      process.env.SMTP_FROM || process.env.SMTP_USER || "noreply@localhost";
    const host = process.env.SMTP_HOST;

    if (!host) {
      console.warn(
        "[notification-service] SMTP_HOST not set; email not sent (record still stored)",
      );
      return { sent: false, skippedReason: "smtp_not_configured" };
    }

    const mail = {
      from,
      to: params.to,
      subject: params.subject,
      text: params.text,
      html: params.html,
    };
    if (params.kind === NotificationKind.ORG_APPLICATION_OTP) {
      await sendOtp(host, mail);
    } else {
      await getTransporter(host).sendMail(mail);
    }

    return { sent: true };
  }
}

export const emailProvider = new EmailProvider();
