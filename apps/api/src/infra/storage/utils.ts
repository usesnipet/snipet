import { env } from "#src/env.js";
import { BadRequestException } from "@nestjs/common";

import type { ValueTransformer } from "typeorm";

/** Stored keys ("agents/x.webp") are served under /api/files/. */
const base = `${env.PUBLIC_URL}/api/files/`;

/** Public URL of a storage key. Plain concatenation: path.join would collapse the "//" in "http://". */
export const toStorageUrl = (key: string) => base + key;

export const fromStorageUrl = (url: string) => (url.startsWith(base) ? url.slice(base.length) : url);

/** Column holding a file path: reads as the public URL, writes back as the path. */
export const storagePathTransformer: ValueTransformer = {
  from: (path: string | null) => path && toStorageUrl(path),
  to: (url: string | null | undefined) => url && fromStorageUrl(url),
};

/** The storage key of a stored path or its public URL. */
export const storageKeyOf = (pathOrUrl: string) => fromStorageUrl(pathOrUrl);

/**
 * Path segments of letters, digits, "-", "_" and "."; no segment starts with
 * a dot, so "..", hidden files and absolute keys are out.
 */
const KEY_RE = /^[\w-][\w.-]*(\/[\w-][\w.-]*)*$/;

/** Asserts that the key is a valid storage key.
 * @param key - The key to assert.
 * @throws {BadRequestException} If the key is not a valid storage key.
 * @example
 * assertKey("agents/a.webp"); // valid
 * assertKey("agents/a.webp/b.webp"); // invalid
 */
export function assertKey(key: string): void {
  if (!KEY_RE.test(key)) throw new BadRequestException("Invalid file key");
}

/**
 * The validated path of key (or of the prefix itself) inside prefix. Every
 * storage driver builds its paths through this, so a key can never escape
 * its prefix ("..", absolute paths, hidden files).
 */
export function storagePath(prefix: string, key = ""): string {
  const path = key ? `${prefix}/${key}` : prefix;
  assertKey(path);
  return path;
}
