import type { MailPayloads, MailTemplate } from "./mail.types.js";

/** Each template's subject. Not in the .hbs: subjects are plain text, so they must not be HTML-escaped. */
export const mailSubjects: { [T in MailTemplate]: (payload: MailPayloads[T]) => string } = {
  "verify-email": () => "Verify your Snipet email",
  "change-email": () => "Confirm your new Snipet email",
  "reset-password": () => "Reset your Snipet password",
  invite: ({ tenantName }) => `You're invited to ${tenantName} on Snipet`,
};
