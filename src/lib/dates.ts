// Day arithmetic on YYYY-MM-DD strings, timezone-free.

export const toDay = (d: Date) => d.toISOString().slice(0, 10);
export const parseDay = (day: string) => new Date(day + "T00:00:00Z");
export const addDays = (day: string, n: number) => toDay(new Date(parseDay(day).getTime() + n * 86400000));
export const diffDays = (a: string, b: string) => Math.round((parseDay(b).getTime() - parseDay(a).getTime()) / 86400000);
export const today = () => toDay(new Date());

export function* eachDay(from: string, to: string) {
  for (let d = from; d <= to; d = addDays(d, 1)) yield d;
}

/** Monday of the week containing day. */
export function weekStart(day: string) {
  const dow = (parseDay(day).getUTCDay() + 6) % 7;
  return addDays(day, -dow);
}
export const monthStart = (day: string) => day.slice(0, 8) + "01";
export function monthEnd(day: string) {
  const d = parseDay(monthStart(day));
  d.setUTCMonth(d.getUTCMonth() + 1);
  return addDays(toDay(d), -1);
}

const fmt = (opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...opts });
const F_LONG = fmt({ day: "numeric", month: "long", year: "numeric" });
const F_SHORT = fmt({ day: "numeric", month: "short" });
const F_MONTH = fmt({ month: "long", year: "numeric" });
const F_MONTH_SHORT = fmt({ month: "short", year: "2-digit" });

export const formatDay = (day: string) => F_LONG.format(parseDay(day));
export const formatDayShort = (day: string) => F_SHORT.format(parseDay(day));
export const formatMonth = (day: string) => F_MONTH.format(parseDay(day));
export const formatMonthShort = (day: string) => F_MONTH_SHORT.format(parseDay(day));

export function formatDuration(from: string, to: string) {
  const days = Math.max(0, diffDays(from, to));
  const years = Math.floor(days / 365.25);
  const months = Math.floor((days - years * 365.25) / 30.44);
  if (years > 0) return `${years} yr${years > 1 ? "s" : ""}${months ? ` ${months} mo` : ""}`;
  if (months > 0) return `${months} month${months > 1 ? "s" : ""}`;
  return `${days} day${days === 1 ? "" : "s"}`;
}

/** 04.12.26: the compact date used in tables and tickers. */
export const formatDayNum = (day: string) => `${day.slice(8, 10)}.${day.slice(5, 7)}.${day.slice(2, 4)}`;
