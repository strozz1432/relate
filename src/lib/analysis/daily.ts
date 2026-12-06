import { db } from "../db";
import { getConversation, getProfile } from "../store";
import { estimateRun, latestJob, startAnalysis } from "./engine";
import { withAi } from "./credentials";
import { aiConfigured, defaultTier } from "./llm";

/** Local hour after which the day's automatic reading may start. Early morning, when the previous day is complete. */
const START_HOUR = 4;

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
      // A run that was stopped or cut short is the owner's to resume, with the model they choose.
      if (last === "cancelled" || last === "interrupted" || last === "failed") continue;
      db().prepare("UPDATE telegram_links SET auto_day = ? WHERE user_id = ?").run(day, link.user_id);
      // Each bubble's daily reading is charged to that bubble's own Claude access.
      withAi(link.user_id, () => {
        if (aiConfigured() && estimateRun(conv.id).days > 0) startAnalysis(conv, state.profile, defaultTier());
      });
    } catch (e) {
      console.error("daily reading failed", e);
    }
  }
}
