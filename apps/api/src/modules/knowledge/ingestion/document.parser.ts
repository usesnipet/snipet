import mammoth from "mammoth";
import { extname } from "node:path";
import { extractText } from "unpdf";

/** A part of a document under one heading, or one page of a PDF. */
export interface DocumentSection {
  heading: string | null;
  page: number | null;
  text: string;
}

/** A document that can't be read; retrying won't help, so it fails right away. */
export class UnreadableDocumentError extends Error {
  override readonly name = "UnreadableDocumentError";
}

type Format = "text" | "markdown" | "html" | "pdf" | "docx";

const BY_MIME: Record<string, Format> = {
  "text/plain": "text",
  "text/csv": "text",
  "application/json": "text",
  "text/markdown": "markdown",
  "text/x-markdown": "markdown",
  "text/html": "html",
  "application/xhtml+xml": "html",
  "application/pdf": "pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
};

const BY_EXTENSION: Record<string, Format> = {
  ".txt": "text",
  ".csv": "text",
  ".json": "text",
  ".log": "text",
  ".md": "markdown",
  ".markdown": "markdown",
  ".mdx": "markdown",
  ".html": "html",
  ".htm": "html",
  ".pdf": "pdf",
  ".docx": "docx",
};

/** The format, by MIME type first (ignoring parameters like charset), else by the name's extension. */
export function formatOf(mimeType: string | null, name: string): Format | null {
  const mime = mimeType?.split(";")[0].trim().toLowerCase();
  return (mime && BY_MIME[mime]) || BY_EXTENSION[extname(name).toLowerCase()] || null;
}

/** The document's text split into sections; throws UnreadableDocumentError for formats it can't read. */
export async function parseDocument(body: Buffer, mimeType: string | null, name: string): Promise<DocumentSection[]> {
  const format = formatOf(mimeType, name);
  switch (format) {
    case "text":
      return [{ heading: null, page: null, text: body.toString("utf8") }];
    case "markdown":
      return markdownSections(body.toString("utf8"));
    case "html":
      return htmlSections(body.toString("utf8"));
    case "pdf":
      return pdfSections(body);
    case "docx":
      return htmlSections((await mammoth.convertToHtml({ buffer: body })).value);
    default:
      throw new UnreadableDocumentError(`unsupported file type ${mimeType ?? extname(name) ?? "unknown"}`);
  }
}

/** One section per heading; the text before the first heading has none. */
export function markdownSections(markdown: string): DocumentSection[] {
  const sections: DocumentSection[] = [];
  let current: DocumentSection = { heading: null, page: null, text: "" };
  let inFence = false;
  for (const line of markdown.split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
    const heading = inFence ? null : /^#{1,6}\s+(.+?)\s*#*\s*$/.exec(line);
    if (heading) {
      sections.push(current);
      current = { heading: heading[1], page: null, text: "" };
    } else {
      current.text += line + "\n";
    }
  }
  sections.push(current);
  return sections.filter((s) => s.text.trim());
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entity, code: string) => {
    if (code[0] === "#") {
      const point = code[1] === "x" || code[1] === "X" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(point) ? String.fromCodePoint(point) : entity;
    }
    return ENTITIES[code.toLowerCase()] ?? entity;
  });
}

/**
 * Headings split the sections, block tags become line breaks and the rest of
 * the markup is dropped.
 */
// ponytail: regex HTML stripping, enough for docs and DOCX output; a real parser if messy web pages read badly.
export function htmlSections(html: string): DocumentSection[] {
  const marked = html
    .replace(/<(script|style|head|noscript|template)\b[\s\S]*?<\/\1>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(
      /<h[1-6]\b[^>]*>([\s\S]*?)<\/h[1-6]>/gi,
      (_, inner: string) => `\n\u0000${inner.replace(/<[^>]+>/g, "")}\u0000\n`,
    )
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr|section|article|blockquote|pre|table|ul|ol)>/gi, "\n\n")
    .replace(/<\/(td|th)>/gi, " ")
    .replace(/<[^>]+>/g, "");
  const sections: DocumentSection[] = [];
  let current: DocumentSection = { heading: null, page: null, text: "" };
  for (const [index, part] of decodeEntities(marked).split("\u0000").entries()) {
    // Odd parts are the headings' text.
    if (index % 2 === 1) {
      sections.push(current);
      current = { heading: part.replace(/\s+/g, " ").trim(), page: null, text: "" };
    } else {
      current.text += part.replace(/[ \t]+/g, " ").replace(/\n[ \t]+/g, "\n");
    }
  }
  sections.push(current);
  return sections.filter((s) => s.text.trim());
}

async function pdfSections(body: Buffer): Promise<DocumentSection[]> {
  let pages: string[];
  try {
    ({ text: pages } = await extractText(new Uint8Array(body)));
  } catch (error) {
    throw new UnreadableDocumentError(`unreadable PDF: ${error instanceof Error ? error.message : String(error)}`);
  }
  const sections = pages.map((text, index) => ({ heading: null, page: index + 1, text }));
  // A scanned PDF has pages but no text layer.
  if (!sections.some((s) => s.text.trim()))
    throw new UnreadableDocumentError("PDF has no text (scanned? OCR is not supported)");
  return sections.filter((s) => s.text.trim());
}
