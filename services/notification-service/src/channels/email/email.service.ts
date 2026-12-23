import {
  EmailProvider,
  type EmailMessage,
  emailProvider as defaultProvider,
} from "./email.provider";

export class EmailService {
  constructor(private readonly provider: EmailProvider = defaultProvider) {}

  async sendNotificationMail(
    params: EmailMessage,
  ): Promise<{ sent: boolean; skippedReason?: string }> {
    return this.provider.send(params);
  }
}

export const emailService = new EmailService();
