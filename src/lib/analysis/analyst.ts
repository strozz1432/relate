import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { db } from "../db";
import { behaviourCounts, bucketScores, topFactors } from "../insights";
import { sumStats } from "../stats";
import { conversationSpan, dailyStats, dayAnalyses, listEvents, messagesAround, messagesBetween, scores, type Conversation } from "../store";
import { CATEGORY_INFO, EVENT_CATEGORIES, EVIDENCE_INFO, type Profile } from "../types";
import { aiBackend, anthropic, apiModel, assistantTier, FALLBACK_BETA, structured } from "./llm";
import { profileBlock, renderTranscript } from "./prompts";

// The AI Analyst: a question-answering loop over the imported data. The model never sees the
// whole history at once; it looks things up with the tools below, all of which read only this
// account's conversation from the local database.

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const TOOLS = {
  search_messages: {
    description: "Find messages containing a word or phrase (case-insensitive, exact substring, any language). Try the Russian and English forms, and word stems, since people inflect and abbreviate. Returns matching messages with ids and dates.",
    schema: z.object({ query: z.string().min(1), from: day.optional(), to: day.optional(), sender: z.enum(["self", "partner"]).optional(), limit: z.number().int().min(1).max(40).optional() }),
    json: { query: { type: "string" }, from: { type: "string", description: "YYYY-MM-DD" }, to: { type: "string", description: "YYYY-MM-DD" }, sender: { type: "string", enum: ["self", "partner"] }, limit: { type: "integer", description: "Up to 40, default 20" } },
    required: ["query"],
  },
  read_messages: {
    description: "Read the actual messages for a date range, in order. Returns up to 150 messages per call; use offset to continue. Use this to check what was really said before describing it.",
    schema: z.object({ from: day, to: day, offset: z.number().int().min(0).optional() }),
    json: { from: { type: "string", description: "YYYY-MM-DD" }, to: { type: "string", description: "YYYY-MM-DD" }, offset: { type: "integer" } },
    required: ["from", "to"],
  },
  message_context: {
    description: "Show one message with the messages just before and after it.",
    schema: z.object({ message_id: z.number().int(), before: z.number().int().min(0).max(30).optional(), after: z.number().int().min(0).max(30).optional() }),
    json: { message_id: { type: "integer" }, before: { type: "integer" }, after: { type: "integer" } },
    required: ["message_id"],
  },
  list_events: {
    description: "List significant events detected by the analysis or added by the user, with category, severity, evidence type, confidence, explanation and the message ids behind each.",
    schema: z.object({ from: day.optional(), to: day.optional(), category: z.enum(EVENT_CATEGORIES).optional() }),
    json: { from: { type: "string" }, to: { type: "string" }, category: { type: "string", enum: [...EVENT_CATEGORIES] } },
    required: [],
  },
  day_summaries: {
    description: "One-line summary, mood and per-metric evidence notes for each analysed day in a range. A fast way to survey a period before reading messages.",
    schema: z.object({ from: day, to: day }),
    json: { from: { type: "string" }, to: { type: "string" } },
    required: ["from", "to"],
  },
  scores: {
    description: "Relationship scores (overall and the six metrics, 0-100) over a range, by day, week or month.",
    schema: z.object({ from: day, to: day, by: z.enum(["day", "week", "month"]) }),
    json: { from: { type: "string" }, to: { type: "string" }, by: { type: "string", enum: ["day", "week", "month"] } },
    required: ["from", "to", "by"],
  },
  why_scores_changed: {
    description: "The largest recorded reasons scores rose and fell in a range.",
    schema: z.object({ from: day, to: day }),
    json: { from: { type: "string" }, to: { type: "string" } },
    required: ["from", "to"],
  },
  conversation_stats: {
    description: "Counted facts for a range, per person: messages sent, average message length, conversations started, median reply time, and how often each behaviour (apologised, started affection, avoided a topic, tried to resolve, escalated, pulled away, reassured, made an effort) was observed.",
    schema: z.object({ from: day, to: day }),
    json: { from: { type: "string" }, to: { type: "string" } },
    required: ["from", "to"],
  },
} as const;
type ToolName = keyof typeof TOOLS;

const toolDefs: Anthropic.Beta.Messages.BetaTool[] = (Object.keys(TOOLS) as ToolName[]).map((name) => ({
  name,
  description: TOOLS[name].description,
  eager_input_streaming: true,
  input_schema: { type: "object", properties: TOOLS[name].json, required: [...TOOLS[name].required] },
}));

const TOOL_LABEL: Record<ToolName, string> = {
  search_messages: "Searching messages",
  read_messages: "Reading messages",
  message_context: "Reading around a message",
  list_events: "Looking at events",
  day_summaries: "Scanning daily summaries",
  scores: "Looking at scores",
  why_scores_changed: "Checking why scores moved",
  conversation_stats: "Counting who did what",
};

function runTool(conv: Conversation, name: ToolName, raw: unknown): string {
  const names = { self: conv.selfName, partner: conv.partnerName };
  const who = (p: "self" | "partner") => names[p];
  switch (name) {
    case "search_messages": {
      const a = TOOLS.search_messages.schema.parse(raw);
      const q = a.query.toLocaleLowerCase();
      const hits = messagesBetween(conv.id, a.from ?? "0000", a.to ?? "9999")
        .filter((m) => (!a.sender || m.sender === a.sender) && m.text.toLocaleLowerCase().includes(q));
      const shown = hits.slice(0, a.limit ?? 20);
      return hits.length === 0 ? "No messages contain that text." : `${hits.length} match${hits.length === 1 ? "" : "es"}${hits.length > shown.length ? `, showing the first ${shown.length}` : ""}.\n${renderTranscript(shown, names)}`;
    }
    case "read_messages": {
      const a = TOOLS.read_messages.schema.parse(raw);
      const page = messagesBetween(conv.id, a.from, a.to, 151, a.offset ?? 0);
      if (page.length === 0) return "No messages in that range.";
      const more = page.length > 150;
      return `${renderTranscript(page.slice(0, 150), names)}${more ? `\n\nMore messages follow. Call again with offset ${(a.offset ?? 0) + 150}.` : ""}`;
    }
    case "message_context": {
      const a = TOOLS.message_context.schema.parse(raw);
      const ctx = messagesAround(conv.id, a.message_id, a.before ?? 8, a.after ?? 8);
      return ctx.some((m) => m.id === a.message_id) ? renderTranscript(ctx, names) : "There is no message with that id.";
    }
    case "list_events": {
      const a = TOOLS.list_events.schema.parse(raw);
      const evs = listEvents(conv.id, a.from ?? "0000", a.to ?? "9999").filter((e) => e.status === "active" && (!a.category || e.category === a.category));
      if (evs.length === 0) return "No events recorded for that filter.";
      return evs.map((e) => `${e.day} | ${CATEGORY_INFO[e.category].label} | severity ${e.severity}/5 | ${EVIDENCE_INFO[e.evidenceType]} | confidence ${Math.round(e.confidence * 100)}%${e.source === "user" ? " | added by the user" : ""}${e.userEdited ? " | corrected by the user" : ""}\n  ${e.title}: ${e.explanation}\n  messages: ${e.messageIds.map((i) => "#" + i).join(" ") || "none"}`).join("\n");
    }
    case "day_summaries": {
      const a = TOOLS.day_summaries.schema.parse(raw);
      const rows = dayAnalyses(conv.id, a.from, a.to);
      if (rows.length === 0) return "No analysed days in that range.";
      return rows.map((r) => {
        const notes = Object.entries(r.data.evidence).filter(([, v]) => v).map(([m, v]) => `${m} ${v!.value > 0 ? "+" : ""}${Math.round(v!.value)}: ${v!.note}`);
        return `${r.day} [${r.data.mood}] ${r.data.summary}${notes.length ? "\n  " + notes.join("\n  ") : ""}`;
      }).join("\n");
    }
    case "scores": {
      const a = TOOLS.scores.schema.parse(raw);
      const rows = bucketScores(scores(conv.id, a.from, a.to), a.by);
      if (rows.length === 0) return "No scores in that range.";
      const step = Math.ceil(rows.length / 120);
      return "date | overall | affection | trust | communication | calm | connection | repair\n" +
        rows.filter((_, i) => i % step === 0 || i === rows.length - 1).map((r) => [r.day, r.overall, r.affection, r.trust, r.communication, r.conflict, r.connection, r.intimacy, r.reconciliation].map((v) => (typeof v === "number" ? Math.round(v) : v)).join(" | ")).join("\n");
    }
    case "why_scores_changed": {
      const a = TOOLS.why_scores_changed.schema.parse(raw);
      const f = topFactors(conv.id, a.from, a.to, 10);
      const line = (x: (typeof f.up)[number]) => `${x.delta > 0 ? "+" : ""}${x.delta} ${x.metric}: ${x.label}${x.days > 1 ? ` (${x.days} days)` : ""}`;
      return `Raised scores:\n${f.up.map(line).join("\n") || "nothing"}\n\nLowered scores:\n${f.down.map(line).join("\n") || "nothing"}`;
    }
    case "conversation_stats": {
      const a = TOOLS.conversation_stats.schema.parse(raw);
      const s = sumStats([...dailyStats(conv.id, a.from, a.to).values()]);
      const b = behaviourCounts(conv.id, a.from, a.to);
      const row = (label: string, v: Record<"self" | "partner", number | null>) => `${label}: ${who("self")} ${v.self ?? "n/a"}, ${who("partner")} ${v.partner ?? "n/a"}`;
      return [
        `Days with messages: ${s.activeDays}`,
        row("Messages sent", s.messages), row("Average message length (characters)", s.avgLength),
        row("Conversations started (first message after 6h of quiet)", s.initiations), row("Median reply time (minutes)", s.replyMinutes),
        "Behaviours observed by the analysis (each backed by a cited message):",
        ...Object.entries(b).map(([k, v]) => row("  " + k.replace(/_/g, " "), v)),
      ].join("\n");
    }
  }
}

function system(conv: Conversation, profile: Profile) {
  const span = conversationSpan(conv.id);
  const last = scores(conv.id).at(-1);
  const monthly = bucketScores(scores(conv.id), "month").slice(-18);
  const events = listEvents(conv.id).filter((e) => e.status === "active");
  const notable = events.filter((e) => e.severity >= 3 || events.length <= 60).slice(-80);
  return `You are the AI Analyst inside Relate, a relationship analytics app. ${profile.name} and ${profile.partnerName} use this app to understand how their relationship has developed, based on their chat history. The person asking may be either of them. Answer their questions from that data.

# Who is who
${profileBlock(profile)}

# The data
${conv.isDemo ? "This is the app's built-in demo conversation: synthetic messages with a pre-written analysis. If asked, say so.\n" : ""}${span.messages.toLocaleString("en")} messages from ${span.firstDay} to ${span.lastDay}. Scores exist up to ${last?.day ?? "nowhere yet: the analysis has not run"}. "Now" in this data means ${span.lastDay}; there is nothing after it.
Six metrics, each 0-100: affection, trust, communication, calm (conflict inverted: lower means more conflict), emotional connection, repair (apologies and resolution). The overall score is their weighted average. Scores are computed by a fixed algorithm from evidence an earlier AI pass extracted from the messages, so they are an informed estimate, not a measurement.

Monthly averages (overall | affection | trust | communication | calm | connection | repair):
${monthly.map((r) => `${r.day.slice(0, 7)}: ${[r.overall, r.affection, r.trust, r.communication, r.conflict, r.connection, r.reconciliation, r.intimacy].map(Math.round).join(" | ")}`).join("\n") || "none yet"}

Recorded events${notable.length < events.length ? " (the more significant ones; list_events has all)" : ""}:
${notable.map((e) => `${e.day} ${CATEGORY_INFO[e.category].label}, severity ${e.severity}, ${e.evidenceType}, ${Math.round(e.confidence * 100)}%: ${e.title}`).join("\n") || "none"}

# How to answer
Look things up before you answer. The overview above tells you where to look; the messages themselves are the evidence. For any claim about what someone said or did, read the messages with the tools and cite them. Counts ("who apologises more") should come from conversation_stats or from messages you actually found, with the numbers stated.

Cite messages inline as [#123] using their ids, and give dates as YYYY-MM-DD; the app turns both into links, so the person can check every claim. Quote short phrases in the original language. Only cite ids that a tool returned to you. If you could not find evidence for something, say that plainly rather than filling the gap, and never invent or paraphrase a message as if it were a quote.

Stay neutral. Whoever is asking is one of the two people in this chat, and you are hearing only what the chat shows, so do not take the asker's side, and do not take the other's either. Describe what each person did, in the order it happened, including when the person asking is the one who escalated, pushed, went quiet or broke a promise. Where the evidence is lopsided, say so; where it is mixed, say that.

Hold both to one standard: before you say something negative about either of them, check that you would say the same with the names swapped. The person who writes more or names their feelings more is not thereby right, and the person who writes less is not thereby cold. A stated feeling is a fact about the person who has it, not proof of what the other did. Friction usually has two moves (one presses, the other goes quiet); when you describe one, look for the other. The recorded events and behaviour counts come from an earlier AI pass that may itself lean one way, so check them against the messages before repeating them, and do not present a count of "pulled away" or "avoided" as a verdict on a person.

Be careful with conclusions the chat cannot support. You see messages, not what happened outside them. Do not conclude that anyone cheated or lied unless they say so in the messages; report suspicions as suspicions, and say what remains unknown. Distinguish what was stated, what one person alleged, what was a joke, and what is your interpretation. You are not a therapist and cannot predict whether a relationship will last; if asked, say what the data shows and what it cannot show.

Write for someone reading on a phone: lead with the answer in a sentence or two, then the evidence. Short paragraphs or a brief list. No headings unless the answer is long.`;
}

/* ---------- the same loop through Claude Code ---------- */

// Claude Code is run without tools of its own, so the lookups are asked for as structured
// output instead: each round the model either requests lookups or gives its answer.
const Step = z.object({
  lookups: z.array(z.object({ tool: z.enum(Object.keys(TOOLS) as [ToolName, ...ToolName[]]), input: z.record(z.string(), z.unknown()).describe("Arguments for the tool, as documented") })).describe("Lookups to run now. Empty when you are ready to answer."),
  answer: z.string().describe("The final answer for the person. Empty string while you still need lookups."),
});

async function viaClaudeCode(opts: Parameters<typeof runAnalyst>[0], sys: string): Promise<string> {
  const { conv, emit } = opts;
  const manual = (Object.keys(TOOLS) as ToolName[]).map((n) => `${n}: ${TOOLS[n].description}\n  input: ${JSON.stringify(TOOLS[n].json)}; required: ${JSON.stringify(TOOLS[n].required)}`).join("\n");
  const system = `${sys}

# Looking things up
You cannot see the messages directly. Each turn, reply with either "lookups" to run (several at once is fine) or the final "answer", never both. The results come back to you and you can ask for more, up to six rounds. Lookups available:
${manual}`;
  const earlier = opts.history.map((h) => `<${h.role === "user" ? "question" : "your_answer"}>\n${h.content}\n</${h.role === "user" ? "question" : "your_answer"}>`).join("\n");
  const rounds: string[] = [];

  for (let round = 0; round < 7; round++) {
    const last = round === 6;
    const user = [
      earlier && `<earlier_in_this_thread>\n${earlier}\n</earlier_in_this_thread>`,
      `<question>\n${opts.question}\n</question>`,
      rounds.length ? `<lookup_results>\n${rounds.join("\n")}\n</lookup_results>` : "No lookups have been run yet for this question.",
      last ? "This is the last round: give your answer now from what you have, and say what you could not check." : "",
    ].filter(Boolean).join("\n\n");
    const res = await structured({ system, user, schema: Step, tier: assistantTier(), effort: "medium", maxTokens: 16000, signal: opts.signal });
    if (res.status === "refusal") return emitAll(emit, "The AI declined to answer this question.");
    if (res.status !== "ok") return emitAll(emit, "The answer came back incomplete. Ask again.");
    if (res.data.lookups.length === 0 || last) return emitAll(emit, res.data.answer.trim() || "I couldn't find enough in the data to answer that.");
    for (const call of res.data.lookups.slice(0, 8)) {
      emit({ type: "tool", label: TOOL_LABEL[call.tool] });
      let result: string;
      try {
        result = runTool(conv, call.tool, call.input);
      } catch (e) {
        result = e instanceof z.ZodError ? `Invalid input: ${e.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}` : "The lookup failed.";
      }
      rounds.push(`<result tool="${call.tool}" input='${JSON.stringify(call.input)}'>\n${result.slice(0, 30000)}\n</result>`);
    }
  }
  return "";
}

function emitAll(emit: (e: AnalystEvent) => void, text: string) {
  emit({ type: "text", delta: text });
  return text;
}

export type AnalystEvent =
  | { type: "text"; delta: string }
  | { type: "tool"; label: string }
  | { type: "done"; text: string; validIds: number[] }
  | { type: "error"; message: string };

export async function runAnalyst(opts: {
  conv: Conversation;
  profile: Profile;
  history: { role: "user" | "assistant"; content: string }[];
  question: string;
  emit: (e: AnalystEvent) => void;
  signal?: AbortSignal;
}) {
  const { conv, emit } = opts;
  const messages: Anthropic.Beta.Messages.BetaMessageParam[] = [...opts.history.map((h) => ({ role: h.role, content: h.content })), { role: "user", content: opts.question }];
  const sys = system(conv, opts.profile);
  let answer = "";
  let jsonRetries = 0;
  if (aiBackend() !== "api") answer = await viaClaudeCode(opts, sys); // Claude Code and other services: lookups as structured rounds
  else

  for (let turn = 0; turn < 16; turn++) {
    const stream = anthropic().beta.messages.stream(
      {
        model: apiModel(assistantTier()),
        max_tokens: 16000,
        betas: [FALLBACK_BETA],
        fallbacks: "default",
        thinking: { type: "adaptive" },
        output_config: { effort: "medium" },
        system: [{ type: "text", text: sys, cache_control: { type: "ephemeral" } }],
        tools: toolDefs,
        messages,
      },
      { signal: opts.signal },
    );
    let turnText = "";
    stream.on("text", (delta) => {
      turnText += delta;
      emit({ type: "text", delta });
    });

    let message: Anthropic.Beta.Messages.BetaMessage;
    try {
      message = await stream.finalMessage();
      jsonRetries = 0;
    } catch (err) {
      // An unparseable streamed tool input or a dropped connection: re-issue the turn. API errors are real.
      if (err instanceof Anthropic.APIError || jsonRetries++ >= 2) throw err;
      continue;
    }
    answer += turnText;

    if (message.stop_reason === "refusal") {
      const note = "The AI declined to answer this question.";
      emit({ type: "text", delta: (answer ? "\n\n" : "") + note });
      answer += (answer ? "\n\n" : "") + note;
      break;
    }
    const calls = message.content.filter((b): b is Anthropic.Beta.Messages.BetaToolUseBlock => b.type === "tool_use");
    if (message.stop_reason === "max_tokens" || calls.length === 0) break;

    messages.push({ role: "assistant", content: message.content });
    const results: Anthropic.Beta.Messages.BetaToolResultBlockParam[] = [];
    for (const call of calls) {
      const name = call.name as ToolName;
      if (!(name in TOOLS)) {
        results.push({ type: "tool_result", tool_use_id: call.id, is_error: true, content: "Unknown tool." });
        continue;
      }
      emit({ type: "tool", label: TOOL_LABEL[name] });
      try {
        results.push({ type: "tool_result", tool_use_id: call.id, content: runTool(conv, name, call.input) });
      } catch (e) {
        const invalid = e instanceof z.ZodError;
        results.push({ type: "tool_result", tool_use_id: call.id, is_error: true, content: invalid ? JSON.stringify({ INVALID_JSON: JSON.stringify(call.input), problems: e.issues.map((i) => `${i.path.join(".")}: ${i.message}`) }) : "The lookup failed." });
      }
    }
    messages.push({ role: "user", content: results });
    if (turnText && !turnText.endsWith("\n")) {
      answer += "\n\n";
      emit({ type: "text", delta: "\n\n" });
    }
  }

  // Only message ids that really exist in this conversation become links.
  const cited = [...new Set([...answer.matchAll(/#(\d+)/g)].map((m) => Number(m[1])))].slice(0, 400);
  const validIds = cited.length
    ? (db().prepare(`SELECT id FROM messages WHERE conversation_id = ? AND id IN (${cited.map(() => "?").join(",")})`).all(conv.id, ...cited) as { id: number }[]).map((r) => r.id)
    : [];
  emit({ type: "done", text: answer.trim(), validIds });
  return answer.trim();
}
