import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DATA_DIR } from "./db";

// Field-level encryption for everything a person wrote or the AI wrote about them:
// message bodies, event explanations, summaries, reports, analyst threads.
// AES-256-GCM, random 96-bit IV per value. The key lives outside the database.

let cached: Buffer | null = null;

function key(): Buffer {
  if (cached) return cached;
  const fromEnv = process.env.DATA_ENCRYPTION_KEY;
  if (fromEnv) {
    const k = Buffer.from(fromEnv, "base64");
    if (k.length !== 32) throw new Error("DATA_ENCRYPTION_KEY must be 32 bytes, base64 encoded");
    return (cached = k);
  }
  fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  const file = path.join(DATA_DIR, "encryption.key");
  if (!fs.existsSync(file)) {
    fs.writeFileSync(file, crypto.randomBytes(32).toString("base64"), { mode: 0o600 });
  }
  return (cached = Buffer.from(fs.readFileSync(file, "utf8").trim(), "base64"));
}

export function encrypt(plain: string): string {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const ct = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return `v1.${iv.toString("base64")}.${c.getAuthTag().toString("base64")}.${ct.toString("base64")}`;
}

export function decrypt(packed: string): string {
  const [v, iv, tag, ct] = packed.split(".");
  if (v !== "v1") throw new Error("Unknown ciphertext version");
  const d = crypto.createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64"));
  d.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([d.update(Buffer.from(ct, "base64")), d.final()]).toString("utf8");
}

/** Binary variant for files: iv (12) + tag (16) + ciphertext. */
export function encryptBytes(plain: Buffer): Buffer {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const ct = Buffer.concat([c.update(plain), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), ct]);
}

export function decryptBytes(packed: Buffer): Buffer {
  const d = crypto.createDecipheriv("aes-256-gcm", key(), packed.subarray(0, 12));
  d.setAuthTag(packed.subarray(12, 28));
  return Buffer.concat([d.update(packed.subarray(28)), d.final()]);
}

export const encryptJson = (v: unknown) => encrypt(JSON.stringify(v));
export const decryptJson = <T>(packed: string) => JSON.parse(decrypt(packed)) as T;

/** Keyed hash, used to detect edited messages on re-import without storing plaintext. */
export const fingerprint = (s: string) =>
  crypto.createHmac("sha256", key()).update(s).digest("base64url");

export const randomId = () => crypto.randomBytes(12).toString("base64url");
