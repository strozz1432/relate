import fs from "node:fs";
import path from "node:path";
import { DATA_DIR, db, now } from "./db";
import { decryptBytes, decryptJson, encryptBytes, encryptJson, randomId } from "./crypto";
import { HttpError } from "./auth";

export type Moment = { id: string; day: string; title: string; note: string; author: "self" | "partner"; photos: string[] };

const DIR = path.join(DATA_DIR, "photos");
const file = (id: string) => path.join(DIR, id.replace(/[^A-Za-z0-9_-]/g, ""));
export const MAX_PHOTO_BYTES = 6 * 1024 * 1024;
const MAX_PHOTOS = 12;

export function listMoments(ownerId: string): Moment[] {
  const rows = db().prepare("SELECT id, day, body_enc, author_id FROM moments WHERE owner_id = ? ORDER BY day, created_at").all(ownerId) as { id: string; day: string; body_enc: string; author_id: string | null }[];
  const photos = db().prepare("SELECT id, moment_id FROM photos WHERE owner_id = ? ORDER BY created_at").all(ownerId) as { id: string; moment_id: string }[];
  return rows.map((r) => ({ id: r.id, day: r.day, ...decryptJson<{ title: string; note: string }>(r.body_enc), author: !r.author_id || r.author_id === ownerId ? "self" : "partner", photos: photos.filter((p) => p.moment_id === r.id).map((p) => p.id) }));
}

export function createMoment(ownerId: string, authorId: string, m: { day: string; title: string; note: string }): string {
  const id = randomId();
  db().prepare("INSERT INTO moments (id, owner_id, author_id, day, body_enc, created_at) VALUES (?, ?, ?, ?, ?, ?)").run(id, ownerId, authorId, m.day, encryptJson({ title: m.title, note: m.note }), now());
  return id;
}

export function updateMoment(ownerId: string, id: string, m: { day: string; title: string; note: string }) {
  return db().prepare("UPDATE moments SET day = ?, body_enc = ? WHERE id = ? AND owner_id = ?").run(m.day, encryptJson({ title: m.title, note: m.note }), id, ownerId).changes > 0;
}

export function deleteMoment(ownerId: string, id: string) {
  const ids = db().prepare("SELECT id FROM photos WHERE moment_id = ? AND owner_id = ?").all(id, ownerId) as { id: string }[];
  const ok = db().prepare("DELETE FROM moments WHERE id = ? AND owner_id = ?").run(id, ownerId).changes > 0;
  if (ok) for (const p of ids) fs.rmSync(file(p.id), { force: true });
  return ok;
}

/** Decides the type from the bytes themselves, not from what the browser claimed. */
function sniff(b: Buffer): string | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP") return "image/webp";
  return null;
}

export function addPhoto(ownerId: string, momentId: string, bytes: Buffer): string {
  if (!db().prepare("SELECT 1 FROM moments WHERE id = ? AND owner_id = ?").get(momentId, ownerId)) throw new HttpError(404, "That entry no longer exists.");
  if (bytes.length > MAX_PHOTO_BYTES) throw new HttpError(413, "That photo is too large.");
  const mime = sniff(bytes);
  if (!mime) throw new HttpError(415, "Only JPEG, PNG and WebP photos can be added.");
  const n = (db().prepare("SELECT COUNT(*) n FROM photos WHERE moment_id = ?").get(momentId) as { n: number }).n;
  if (n >= MAX_PHOTOS) throw new HttpError(409, `An entry can hold ${MAX_PHOTOS} photos at most.`);
  const id = randomId();
  fs.mkdirSync(DIR, { recursive: true, mode: 0o700 });
  fs.writeFileSync(file(id), encryptBytes(bytes), { mode: 0o600 });
  db().prepare("INSERT INTO photos (id, owner_id, moment_id, mime, size, created_at) VALUES (?, ?, ?, ?, ?, ?)").run(id, ownerId, momentId, mime, bytes.length, now());
  return id;
}

export function readPhoto(ownerId: string, id: string): { mime: string; data: Buffer } | null {
  const r = db().prepare("SELECT mime FROM photos WHERE id = ? AND owner_id = ?").get(id, ownerId) as { mime: string } | undefined;
  if (!r || !fs.existsSync(file(id))) return null;
  return { mime: r.mime, data: decryptBytes(fs.readFileSync(file(id))) };
}

export function deletePhoto(ownerId: string, id: string) {
  const ok = db().prepare("DELETE FROM photos WHERE id = ? AND owner_id = ?").run(id, ownerId).changes > 0;
  if (ok) fs.rmSync(file(id), { force: true });
  return ok;
}

/** Call before deleting an account: the rows cascade, the files do not. */
export function deleteOwnerPhotoFiles(ownerId: string) {
  for (const p of db().prepare("SELECT id FROM photos WHERE owner_id = ?").all(ownerId) as { id: string }[]) fs.rmSync(file(p.id), { force: true });
}
