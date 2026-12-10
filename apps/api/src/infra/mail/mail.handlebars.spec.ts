import { Role } from "@snipet/shared";

import { renderMailHtml } from "./mail.handlebars.js";
import { mailSubjects } from "./mail.subjects.js";

import type { MailPayloads, MailTemplate } from "./mail.types.js";

const to = "bob@acme.com";
const link = "https://snipet.dev/open?token=abc";
const payloads: MailPayloads = {
  "verify-email": { name: "Ana", link },
  "change-email": { name: "Ana", link },
  "reset-password": { name: "Ana", link },
  invite: { inviterName: "Ana", inviterEmail: "ana@acme.com", role: Role.Admin, tenantName: "Acme", link },
};

describe("renderMailHtml", () => {
  it.each(Object.keys(payloads) as MailTemplate[])("renders %s in the layout, with its link", (template) => {
    const html = renderMailHtml(to, template, payloads[template]);
    expect(html).toMatch(/^<!doctype html>/);
    // Handlebars escapes "=" too; mail clients decode it back.
    expect(html).toContain(`href="${link.replace("=", "&#x3D;")}"`);
    expect(html).toContain("Ana");
    expect(html).toContain(`sent to ${to}`);
  });

  it("escapes variables in the HTML, not in the subject", () => {
    const payload = { ...payloads.invite, tenantName: "<b>A&B</b>" };
    const html = renderMailHtml(to, "invite", payload);
    expect(html).not.toContain("<b>");
    expect(html).toContain("&lt;b&gt;A&amp;B&lt;/b&gt;");
    expect(mailSubjects.invite(payload)).toBe("You're invited to <b>A&B</b> on Snipet");
  });

  it("leaves out the inviter's email when they have none", () => {
    expect(renderMailHtml(to, "invite", payloads.invite)).toContain("Ana (ana@acme.com) invited you");
    expect(renderMailHtml(to, "invite", { ...payloads.invite, inviterEmail: null })).toContain("Ana invited you");
  });

  it("throws when the payload lacks a variable the template uses", () => {
    expect(() => renderMailHtml(to, "reset-password", { link } as MailPayloads["reset-password"])).toThrow("name");
  });
});
