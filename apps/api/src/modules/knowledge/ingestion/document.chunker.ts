import type { DocumentSection } from "./document.parser.js";

/** A piece of a document small enough to embed, with where it came from. */
export interface DocumentChunk {
  content: string;
  heading: string | null;
  page: number | null;
}

export interface ChunkOptions {
  /** Most characters in a chunk; about 4 characters per token. */
  size: number;
  /** Characters of the previous chunk repeated at the start of the next, so a sentence cut in two is found from both. */
  overlap: number;
}

/** About 800 tokens per chunk with 100 of overlap. */
export const DEFAULT_CHUNK_OPTIONS: ChunkOptions = { size: 3200, overlap: 400 };

/**
 * Splits each section into chunks at paragraph breaks, cutting paragraphs
 * longer than a chunk at a space. Chunks never span two sections, so each
 * keeps its section's heading and page.
 */
// ponytail: a run of tiny sections gives tiny chunks; merge neighbours under one chunk if search suffers.
export function chunkSections(sections: DocumentSection[], options = DEFAULT_CHUNK_OPTIONS): DocumentChunk[] {
  return sections.flatMap(({ heading, page, text }) =>
    chunkText(text, options).map((content) => ({ content, heading, page })),
  );
}

export function chunkText(text: string, { size, overlap }: ChunkOptions): string[] {
  // Room for the overlap, so a chunk never grows past `size`.
  const pieceSize = size - overlap;
  const pieces = text
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)
    .flatMap((paragraph) => splitAtSpaces(paragraph, pieceSize));
  const chunks: string[] = [];
  let current = "";
  for (const piece of pieces) {
    if (current && current.length + 2 + piece.length > size) {
      chunks.push(current);
      current = tail(current, overlap);
    }
    current = current ? `${current}\n\n${piece}` : piece;
  }
  if (current) chunks.push(current);
  return chunks;
}

/** Cuts text into parts of at most `max` characters, at the last space before the limit when there is one. */
function splitAtSpaces(text: string, max: number): string[] {
  const parts: string[] = [];
  let rest = text;
  while (rest.length > max) {
    const space = rest.lastIndexOf(" ", max);
    const cut = space > max / 2 ? space : max;
    parts.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) parts.push(rest);
  return parts;
}

/** The last `length` characters of text, starting at a word. */
function tail(text: string, length: number): string {
  if (length <= 0) return "";
  if (text.length <= length) return text;
  const start = text.indexOf(" ", text.length - length);
  return start === -1 ? "" : text.slice(start + 1);
}
