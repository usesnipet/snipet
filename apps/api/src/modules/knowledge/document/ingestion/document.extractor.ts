import { ChunkerType, extract, ExtractInputKind } from "@xberg-io/xberg";

/** A piece of a document small enough to embed, with where it came from. */
export interface DocumentChunk {
  content: string;
  /** The headings above the chunk, joined with " > ". */
  heading: string | null;
  /** The first page the chunk is on, for formats that have pages. */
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

/** A file no retry can read: an unsupported format, or broken bytes. The document fails at once. */
export class UnreadableDocumentError extends Error {
  override readonly name = "UnreadableDocumentError";
}

/**
 * Xberg failures that retrying the same bytes can't fix. Matched on the
 * message: the thrown errors carry no `kind`, despite the typings, only
 * `code: "GenericFailure"`.
 */
const UNREADABLE = /^(Unsupported format|Parsing error|Validation error|Transcription error|Security)/;

/** How long one document may take before it fails as a transient error. */
const EXTRACTION_TIMEOUT_SECS = 120;

/**
 * The document's chunks, extracted and chunked by xberg: markdown output cut
 * at headings, each chunk with its heading path and first page. Small
 * neighbouring sections share a chunk under their common heading; their own
 * headings stay in the text. Throws UnreadableDocumentError for what no retry
 * can read.
 */
export async function extractChunks(
  body: Buffer,
  mimeType: string | null,
  name: string,
  { size, overlap }: ChunkOptions = DEFAULT_CHUNK_OPTIONS,
): Promise<DocumentChunk[]> {
  try {
    const result = await extract(
      { kind: ExtractInputKind.Bytes, bytes: body, mimeType: mimeType ?? undefined, filename: name },
      {
        outputFormat: "markdown",
        extractionTimeoutSecs: EXTRACTION_TIMEOUT_SECS,
        chunking: { maxCharacters: size, overlap, chunkerType: ChunkerType.Markdown },
      },
    );
    const [error] = result.errors ?? [];
    if (error) throw new Error(error.message);
    return (result.results?.[0]?.chunks ?? [])
      .map(({ content, metadata }) => {
        const headingPath = metadata?.headingPath ?? [];
        return {
          content: withoutLeadingHeading(content, headingPath.at(-1)).trim(),
          heading: headingPath.length ? headingPath.join(" > ") : null,
          page: metadata?.firstPage ?? null,
        };
      })
      .filter((chunk) => chunk.content);
  } catch (error) {
    // Not `instanceof Error`: the native binding's errors may come from another realm (jest's VM).
    const message = String((error as { message?: unknown } | null)?.message ?? error);
    if (UNREADABLE.test(message)) throw new UnreadableDocumentError(message);
    throw error;
  }
}

/** The chunk without its first line when that is its own heading, already in `heading` and so in the indexed text. */
function withoutLeadingHeading(content: string, heading: string | undefined): string {
  const [first, ...rest] = content.trimStart().split("\n");
  return heading && first.replace(/^#{1,6}\s+/, "").trim() === heading && first.startsWith("#")
    ? rest.join("\n")
    : content;
}
