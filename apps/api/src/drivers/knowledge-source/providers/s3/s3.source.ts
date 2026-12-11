import { Driver } from "#src/core/manifest/driver.js";
import { s3ConnectionSchema, safeS3Client } from "#src/drivers/shared/s3/s3-client.js";
import { GetObjectCommand, ListObjectsV2Command } from "@aws-sdk/client-s3";
import { posix } from "node:path";
import { z } from "zod";

import type { KnowledgeSourceDriver, SourceList, SourceFile } from "#src/core/knowledge/source.driver.js";
/** How long a download may take: files are bigger than the listing pages `timeout` is meant for. */
const FETCH_TIMEOUT_MS = 5 * 60_000;

export const s3SourceSchema = s3ConnectionSchema.extend({
  /** Comma-separated extensions to index ("md, pdf"); empty indexes every file. */
  extensions: z.string(),
});

export type S3SourceOptions = z.infer<typeof s3SourceSchema>;

/** The lowercased extensions of the `extensions` option, without dots. */
function extensionsOf(options: S3SourceOptions): Set<string> {
  return new Set(
    options.extensions
      .split(",")
      .map((extension) => extension.trim().replace(/^\./, "").toLowerCase())
      .filter(Boolean),
  );
}

/**
 * The objects under a bucket's prefix. S3 has no change feed, so every sync
 * lists them all and compares ETags; the cursor only pages the listing.
 */
export class S3SourceDriver extends Driver(s3SourceSchema) implements KnowledgeSourceDriver<S3SourceOptions> {
  readonly key = "s3";

  async list(options: S3SourceOptions, cursor: string | null): Promise<SourceList> {
    const client = await safeS3Client(options);
    const page = await client.send(
      new ListObjectsV2Command({
        Bucket: options.bucket,
        Prefix: options.prefix || undefined,
        ContinuationToken: cursor ?? undefined,
      }),
      { abortSignal: AbortSignal.timeout(options.timeout * 1000) },
    );
    const extensions = extensionsOf(options);
    const items = (page.Contents ?? [])
      // Keys ending in "/" are folder markers made by consoles, not files.
      .filter(({ Key }) => Key && !Key.endsWith("/"))
      .filter(({ Key }) => !extensions.size || extensions.has(posix.extname(Key!).slice(1).toLowerCase()))
      .map(({ Key, ETag }) => ({
        externalId: Key!,
        version: (ETag ?? "").replaceAll(`"`, ""),
        title: posix.basename(Key!),
      }));
    return { items, cursor: page.NextContinuationToken ?? null };
  }

  async fetch(options: S3SourceOptions, externalId: string): Promise<SourceFile> {
    const client = await safeS3Client(options);
    // ponytail: the whole object is read before the worker checks its size; check ContentLength first if huge files show up.
    const object = await client.send(new GetObjectCommand({ Bucket: options.bucket, Key: externalId }), {
      abortSignal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!object.Body) throw new Error(`object "${externalId}" has no body`);
    const bytes = await object.Body.transformToByteArray();
    // A view over the same memory: Buffer.from(Uint8Array) copies, doubling the file at its peak.
    return {
      body: Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength),
      mimeType: object.ContentType ?? null,
    };
  }
}
