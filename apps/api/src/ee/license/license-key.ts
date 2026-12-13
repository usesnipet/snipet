import { createPublicKey, verify } from "node:crypto";

/**
 * Snipet's license-signing public key: raw Ed25519, hex, as the snipet-license app shows it.
 * Hard-coded so a deployment can't swap in its own key through configuration.
 */
export const LICENSE_PUBLIC_KEY = "02cc72cc676370ccc433cf65829c219312febd6dc30c915df52bbaf6ff6aa66a";

/** What a v1 license key grants, as signed by Snipet. */
export interface LicensePayload {
  /** Who the license was issued to. */
  sub: string;
  /** What it licenses, e.g. `snipet-ee`; one signing key serves every product. */
  product: string;
  /** End of the license, ISO 8601. */
  exp: string;
}

/** DER prefix that wraps a raw 32-byte Ed25519 key as SPKI, the form node:crypto imports. */
const ED25519_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");

/** A raw Ed25519 public key (64 hex characters) as a KeyObject. */
export function ed25519PublicKey(hex: string) {
  const raw = Buffer.from(hex, "hex");
  if (raw.length !== 32) throw new Error("license public key must be 32 bytes, hex-encoded");
  return createPublicKey({ key: Buffer.concat([ED25519_SPKI_PREFIX, raw]), format: "der", type: "spki" });
}

/**
 * Verifies a license key, `v1.base64url(payload JSON).base64url(Ed25519 signature)`, offline, and returns its payload.
 * Throws unless Snipet signed it, for `product`, and it hasn't expired. The version decides how a key is validated and
 * what it can grant, so one this release doesn't know is refused. The signature covers the text before it, version
 * included: a key can't be relabeled as a version with weaker checks.
 */
export function verifyLicenseKey(
  licenseKey: string,
  expected: { product: string; publicKeyHex?: string; now?: Date },
): LicensePayload {
  const [version, payloadPart, signaturePart, ...rest] = licenseKey.trim().split(".");
  if (!payloadPart || !signaturePart || rest.length > 0) throw new Error("license key: malformed");
  if (version !== "v1") throw new Error(`license key: version ${version} isn't supported by this release`);
  const isSigned = verify(
    null,
    Buffer.from(`${version}.${payloadPart}`),
    ed25519PublicKey(expected.publicKeyHex ?? LICENSE_PUBLIC_KEY),
    Buffer.from(signaturePart, "base64url"),
  );
  if (!isSigned) throw new Error("license key: invalid signature");

  const payload = JSON.parse(Buffer.from(payloadPart, "base64url").toString("utf8")) as LicensePayload;
  if (payload.product !== expected.product) {
    throw new Error(`license key: for ${payload.product}, not ${expected.product}`);
  }

  // An unparsable exp is NaN, and NaN <= now is false: test the opposite so it counts as expired.
  if (!(new Date(payload.exp) > (expected.now ?? new Date()))) {
    throw new Error(`license key: expired ${payload.exp}`);
  }
  return payload;
}
