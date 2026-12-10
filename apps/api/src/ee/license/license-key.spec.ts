import { generateKeyPairSync, sign } from "node:crypto";

import { verifyLicenseKey } from "./license-key.js";

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
/** The raw 32-byte key as hex, the way the snipet-license app shows it. */
const publicKeyHex = publicKey.export({ format: "der", type: "spki" }).subarray(-32).toString("hex");
const expected = { product: "snipet-ee", publicKeyHex, now: new Date("2026-12-09T12:00:00Z") };
const payload = { sub: "acme", product: "snipet-ee", exp: "2027-12-31T00:00:00Z" };

/** A license key signed like the snipet-license app signs them. */
function licenseKey(content: unknown, key = privateKey, version = "v1") {
  const signed = `${version}.${Buffer.from(JSON.stringify(content)).toString("base64url")}`;
  return `${signed}.${sign(null, Buffer.from(signed), key).toString("base64url")}`;
}

describe("verifyLicenseKey", () => {
  it("returns the payload of a key Snipet signed", () => {
    expect(verifyLicenseKey(licenseKey(payload), expected)).toEqual(payload);
  });

  it("refuses a key signed by another key", () => {
    const otherKey = generateKeyPairSync("ed25519").privateKey;
    expect(() => verifyLicenseKey(licenseKey(payload, otherKey), expected)).toThrow("invalid signature");
  });

  it("refuses an edited payload", () => {
    const [version, , signature] = licenseKey(payload).split(".");
    const edited = Buffer.from(JSON.stringify({ ...payload, exp: "2099-01-01" })).toString("base64url");
    expect(() => verifyLicenseKey(`${version}.${edited}.${signature}`, expected)).toThrow("invalid signature");
  });

  it("refuses an expired key, or one without a valid exp", () => {
    expect(() => verifyLicenseKey(licenseKey(payload), { ...expected, now: new Date("2028-01-01") })).toThrow(
      "expired",
    );
    expect(() => verifyLicenseKey(licenseKey({ ...payload, exp: "soon" }), expected)).toThrow("expired");
  });

  it("refuses a key of another product", () => {
    expect(() => verifyLicenseKey(licenseKey({ ...payload, product: "other" }), expected)).toThrow("not snipet-ee");
  });

  it("refuses a version it doesn't know, even relabeled as v1", () => {
    const v2Key = licenseKey(payload, privateKey, "v2");
    expect(() => verifyLicenseKey(v2Key, expected)).toThrow("version v2 isn't supported");
    expect(() => verifyLicenseKey(v2Key.replace("v2.", "v1."), expected)).toThrow("invalid signature");
  });

  it("refuses a malformed key", () => {
    expect(() => verifyLicenseKey("e2e", expected)).toThrow("malformed");
  });
});
