import { renderMailHtml } from "./mail.handlebars.js";
import { mailSubjects } from "./mail.subjects.js";

import type { MailPayloads, MailTemplate } from "./mail.types.js";

const link = "https://snipet.dev/open?token=abc";
const payloads: MailPayloads = {
  "verify-email": { name: "Ana", link },
  "change-email": { name: "Ana", link },
  "reset-password": { name: "Ana", link },
  invite: { inviterName: "Ana", tenantName: "Acme", link },
};

describe("renderMailHtml", () => {
  it.each(Object.keys(payloads) as MailTemplate[])("renders %s in the layout, with its link", (template) => {
    const html = renderMailHtml(template, payloads[template]);
    expect(html).toMatch(/^<!doctype html>/);
    // Handlebars escapes "=" too; mail clients decode it back.
    expect(html).toContain(`href="${link.replace("=", "&#x3D;")}"`);
    expect(html).toContain("Ana");
  });

  it("escapes variables in the HTML, not in the subject", () => {
    const payload = { ...payloads.invite, tenantName: "<b>A&B</b>" };
    const html = renderMailHtml("invite", payload);
    expect(html).not.toContain("<b>");
    expect(html).toContain("&lt;b&gt;A&amp;B&lt;/b&gt;");
    expect(mailSubjects.invite(payload)).toBe("You're invited to <b>A&B</b> on Snipet");
  });

  it("throws when the payload lacks a variable the template uses", () => {
    expect(() => renderMailHtml("reset-password", { link } as MailPayloads["reset-password"])).toThrow("name");
  });
});
