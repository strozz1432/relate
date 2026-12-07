import { db } from "../db";
import { getConversation, getProfile } from "../store";
import { latestJob, pendingDays, startAnalysis } from "./engine";
import { withAi } from "./credentials";
import { aiConfigured, defaultTier } from "./llm";

/** Local hour after which the day's automatic reading may start. Early morning, when the previous day is complete. */
export const START_HOUR = 4;
/** The most days the daily reading, or a "read now" from the Overview, takes on by itself. More than this is a full run, started in Import. */
export const CATCH_UP_DAYS = 31;

/** Whether this bubble's chat is being read by itself every day, and the last day that happened. */
export function autoReading(ownerId: string): { on: boolean; lastDay: string | null; hour: number } {
  const r = db().prepare("SELECT auto_day FROM telegram_links WHERE user_id = ? AND watched_chat_id IS NOT NULL AND enabled = 1").get(ownerId) as { auto_day: string | null } | undefined;
  return { on: !!r, lastDay: r?.auto_day ?? null, hour: START_HOUR };
}

function localNow(tz: string | null) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: tz || "UTC", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" }).formatToParts(new Date());
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  return { day: `${get("year")}-${get("month")}-${get("day")}`, hour: Number(get("hour")) };
}

/**
 * Once a day, for every chat the Telegram bot is saving, read whatever has not been read yet.
 * Only runs where the owner has already agreed to message text being sent for analysis.
 */
export function runDailyReadings() {
  const links = db().prepare("SELECT user_id, tz, auto_day FROM telegram_links WHERE watched_chat_id IS NOT NULL AND enabled = 1").all() as { user_id: string; tz: string | null; auto_day: string | null }[];
  for (const link of links) {
    try {
      const { day, hour } = localNow(link.tz);
      if (link.auto_day === day || hour < START_HOUR) continue;
      const conv = getConversation(link.user_id);
      const state = getProfile(link.user_id);
      if (!conv || conv.isDemo || !state?.aiConsentAt) continue;
      const last = latestJob(conv.id)?.status;
      if (last === "running") continue; // try again at the next tick
      db().prepare("UPDATE telegram_links SET auto_day = ? WHERE user_id = ?").run(day, link.user_id);
      const waiting = pendingDays(conv.id).length;
      if (waiting === 0) continue;
      // A long run that was stopped or cut short is the owner's to resume, with the model they choose.
      // A few days of catching up is the daily reading's own job, whatever happened to the last run.
      if ((last === "cancelled" || last === "interrupted" || last === "failed") && waiting > CATCH_UP_DAYS) continue;
      // Each bubble's daily reading is charged to that bubble's own Claude access.
      withAi(link.user_id, () => {
        if (aiConfigured()) startAnalysis(conv, state.profile, defaultTier());
      });
    } catch (e) {
      console.error("daily reading failed", e);
    }
  }
}
