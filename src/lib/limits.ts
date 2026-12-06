// Small in-memory counters that slow down guessing and flooding. They reset when the server
// restarts, which is acceptable: they are a brake, not a record.

type Entry = { count: number; until: number };
const buckets = new Map<string, Entry>();

function prune() {
  if (buckets.size < 5000) return;
  const t = Date.now();
  for (const [k, v] of buckets) if (v.until <= t) buckets.delete(k);
  if (buckets.size >= 5000) buckets.clear();
}

/** True when `key` has already used up `max` within its window. */
export function blocked(key: string, max: number): boolean {
  const e = buckets.get(key);
  return !!e && e.until > Date.now() && e.count >= max;
}

/** Counts one more against `key`; the window starts at the first count. */
export function hit(key: string, windowMs: number) {
  prune();
  const e = buckets.get(key);
  if (e && e.until > Date.now()) e.count++;
  else buckets.set(key, { count: 1, until: Date.now() + windowMs });
}

export const forget = (key: string) => void buckets.delete(key);

/**
 * The caller's address as the reverse proxy reports it. The proxy appends the address it saw to
 * X-Forwarded-For, so the last entry is the one that cannot be made up by the caller.
 */
export function clientIp(req: Request): string {
  const chain = (req.headers.get("x-forwarded-for") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return chain.at(-1) ?? "direct";
}
