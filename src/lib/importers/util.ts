/** Two independent 32-bit hashes, enough to tell the messages of one chat apart. */
export function hash(s: string): string {
  let a = 0x811c9dc5, b = 5381;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = (Math.imul(b, 33) + c) | 0;
  }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36);
}

const pad = (n: number) => String(n).padStart(2, "0");
/** A moment as YYYY-MM-DDTHH:MM:SS in the local time of the computer doing the import. */
export function localIso(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/** Gives messages without ids of their own a stable one, so a newer export matches the old. */
export function idMaker(prefix: string) {
  const seen = new Map<string, number>();
  return (parts: string) => {
    const key = hash(parts);
    const nth = seen.get(key) ?? 0;
    seen.set(key, nth + 1);
    return `${prefix}${key}${nth ? "-" + nth : ""}`;
  };
}
