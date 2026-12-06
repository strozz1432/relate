// Runs once when the server starts. Schedules the daily automatic reading of chats saved by the Telegram bot.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { runDailyReadings } = await import("./lib/analysis/daily");
  const tick = () => {
    try { runDailyReadings(); } catch (e) { console.error("daily reading failed", e); }
  };
  setTimeout(tick, 60_000).unref();
  setInterval(tick, 15 * 60_000).unref();
}
