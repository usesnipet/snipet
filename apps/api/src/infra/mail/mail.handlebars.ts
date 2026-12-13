import Handlebars from "handlebars";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { mailSubjects } from "./mail.subjects.js";

import type { MailPayloads, MailTemplate } from "./mail.types.js";

/** Templates the others include, never sent on their own. */
const PARTIALS = ["layout", "logo", "button"];

const handlebars = Handlebars.create();

const readTemplate = (name: string): string =>
  readFileSync(join(import.meta.dirname, "templates", `${name}.hbs`), "utf8");

for (const partial of PARTIALS) handlebars.registerPartial(partial, readTemplate(partial));

/** Read on boot, so a missing file fails there and not on the first email. `strict` throws on a variable the payload lacks. */
const compiledTemplates = new Map(
  Object.keys(mailSubjects).map((name) => [name, handlebars.compile(readTemplate(name), { strict: true })]),
);

/** The HTML of `template` for the recipient `to`, whom the layout's footer names; its `{{variables}}` are escaped. */
export function renderMailHtml<T extends MailTemplate>(to: string, template: T, payload: MailPayloads[T]): string {
  return compiledTemplates.get(template)!({ ...payload, to, year: new Date().getFullYear() });
}
