import { env } from "#src/env.js";
import { Injectable, Logger } from "@nestjs/common";
import { createTransport } from "nodemailer";

/** An email to one person, plain text. */
export interface Mail {
  to: string;
  subject: string;
  text: string;
}

/** Sends email over SMTP_URL; without it, logs each message, so links can be followed in development. */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly transport = env.SMTP_URL ? createTransport(env.SMTP_URL) : null;

  async send(mail: Mail): Promise<void> {
    if (!this.transport) {
      this.logger.log(`SMTP_URL unset, not sent: to ${mail.to}, "${mail.subject}"\n${mail.text}`);
      return;
    }
    await this.transport.sendMail({ from: env.MAIL_FROM, ...mail });
  }
}
