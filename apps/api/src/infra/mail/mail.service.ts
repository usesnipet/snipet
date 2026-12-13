import { AppContext } from "#src/common/context/app-context.js";
import { env } from "#src/env.js";
import { Injectable, Logger } from "@nestjs/common";
import { createTransport } from "nodemailer";

import { renderMailHtml } from "./mail.handlebars.js";
import { mailSubjects } from "./mail.subjects.js";

import type { MailPayloads, MailTemplate } from "./mail.types.js";

/** Sends email over SMTP_URL; without it, logs each payload, so links can be followed in development. */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly transport = env.SMTP_URL ? createTransport(env.SMTP_URL) : null;

  /** Emails `to` the template rendered with its payload. */
  async send<T extends MailTemplate>(
    ctx: AppContext,
    to: string,
    template: T,
    payload: MailPayloads[T],
  ): Promise<void> {
    const subject = mailSubjects[template](payload);
    const html = renderMailHtml(to, template, payload);
    if (!this.transport) {
      this.logger.log(`SMTP_URL unset, not sent: to ${to}, "${subject}"\n${JSON.stringify(payload, null, 2)}`);
      return;
    }
    await this.transport.sendMail({ from: env.MAIL_FROM, to, subject, html });
  }
}
