import type { Role } from "@snipet/shared";

/** What each template needs to render, by its file name in templates/. */
export interface MailPayloads {
  "verify-email": { name: string; link: string };
  "change-email": { name: string; link: string };
  "reset-password": { name: string; link: string };
  invite: { inviterName: string; inviterEmail: string | null; tenantName: string; role: Role; link: string };
}

export type MailTemplate = keyof MailPayloads;
