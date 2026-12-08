// Shared vocabulary for the whole product. Pure data, safe to import on the client.

export const METRICS = ["affection", "trust", "communication", "conflict", "connection", "reconciliation", "intimacy"] as const;
export type Metric = (typeof METRICS)[number];

export const METRIC_INFO: Record<Metric, { label: string; description: string }> = {
  affection: { label: "Affection", description: "Expressions of love, warmth, compliments and care." },
  trust: { label: "Trust", description: "Transparency, consistency and how trust is talked about." },
  communication: { label: "Communication", description: "Engagement, responsiveness and willingness to talk." },
  conflict: { label: "Calm", description: "Conflict level, inverted: 100 is calm, lower means more hostility or unresolved arguments." },
  connection: { label: "Connection", description: "Intimacy, support and emotional availability." },
  reconciliation: { label: "Repair", description: "Apologies, forgiveness and attempts to resolve problems." },
  intimacy: { label: "Intimacy", description: "Flirting, desire and how freely you are sexual with each other." },
};

export const EVENT_CATEGORIES = [
  "argument",
  "serious_disagreement",
  "potential_dishonesty",
  "cheating_discussion",
  "broken_promise",
  "jealousy",
  "boundary_violation",
  "apology",
  "reconciliation",
  "breakup_discussion",
  "expression_of_love",
  "milestone",
  "affection_period",
  "distance_period",
  "communication_change",
] as const;
export type EventCategory = (typeof EVENT_CATEGORIES)[number];

export const CATEGORY_INFO: Record<EventCategory, { label: string; tone: "positive" | "negative" | "neutral" }> = {
  argument: { label: "Argument", tone: "negative" },
  serious_disagreement: { label: "Serious disagreement", tone: "negative" },
  potential_dishonesty: { label: "Possible dishonesty", tone: "negative" },
  cheating_discussion: { label: "Infidelity discussed", tone: "negative" },
  broken_promise: { label: "Broken promise", tone: "negative" },
  jealousy: { label: "Jealousy", tone: "negative" },
  boundary_violation: { label: "Boundary crossed", tone: "negative" },
  apology: { label: "Apology", tone: "positive" },
  reconciliation: { label: "Reconciliation", tone: "positive" },
  breakup_discussion: { label: "Breakup discussed", tone: "negative" },
  expression_of_love: { label: "Expression of love", tone: "positive" },
  milestone: { label: "Milestone", tone: "positive" },
  affection_period: { label: "More affection", tone: "positive" },
  distance_period: { label: "Emotional distance", tone: "negative" },
  communication_change: { label: "Change in communication", tone: "neutral" },
};

export const EVIDENCE_TYPES = ["direct", "allegation", "hypothetical", "joke", "interpretation", "user"] as const;
export type EvidenceType = (typeof EVIDENCE_TYPES)[number];

export const EVIDENCE_INFO: Record<EvidenceType, string> = {
  direct: "Stated directly in the messages",
  allegation: "One person's claim, not confirmed",
  hypothetical: "Discussed as a hypothetical",
  joke: "Said as a joke",
  interpretation: "The AI's reading of the tone",
  user: "Added by you",
};

export type Person = "self" | "partner";

export type RelationshipEvent = {
  id: string;
  day: string;
  category: EventCategory;
  severity: number;
  confidence: number;
  evidenceType: EvidenceType;
  people: Person[];
  messageIds: number[];
  title: string;
  explanation: string;
  source: "ai" | "user";
  status: "active" | "dismissed";
  userEdited: boolean;
  needsReview: boolean;
};

export const STAGE_KINDS = ["friends", "talking", "dating", "exclusive", "engaged", "married", "break", "ended", "other"] as const;
export type StageKind = (typeof STAGE_KINDS)[number];
export const STAGE_KIND_LABEL: Record<StageKind, string> = { friends: "Friends", talking: "Talking", dating: "Dating", exclusive: "Exclusive", engaged: "Engaged", married: "Married", break: "On a break", ended: "Broken up", other: "Other" };
/** A stretch where the two had one status (friends, dating, exclusive, married…), starting at the
 *  event that changed it. The AI's reading of the events, not a fact. */
export type Stage = { id: string; start: string; end: string; kind: StageKind; label: string; why: string; confidence: number; /** Added by a person in the bubble, not read by the AI. */ mine?: boolean };

export type Factor = {
  metric: Metric;
  delta: number;
  kind: "evidence" | "event" | "open_conflict" | "silence" | "quiet";
  label: string;
  eventId?: string;
};

export type ScoreRow = { day: string; overall: number } & Record<Metric, number>;

export type DayStats = {
  messages: Record<Person, number>;
  chars: Record<Person, number>;
  initiations: Record<Person, number>;
  /** median seconds this person took to answer the other, when they answered within 6h */
  replySeconds: Record<Person, number | null>;
};

export const BEHAVIOURS = [
  "initiated_affection",
  "apologised",
  "avoided_topic",
  "attempted_resolution",
  "escalated",
  "withdrew",
  "pressured",
  "criticised",
  "dismissed",
  "reassured",
  "made_effort",
] as const;
export type Behaviour = (typeof BEHAVIOURS)[number];

export const BEHAVIOUR_LABEL: Record<Behaviour, string> = {
  initiated_affection: "Started affection",
  apologised: "Apologised",
  avoided_topic: "Avoided a hard topic",
  attempted_resolution: "Tried to resolve",
  escalated: "Escalated",
  withdrew: "Pulled away",
  pressured: "Kept pushing",
  criticised: "Blamed or criticised",
  dismissed: "Brushed off a feeling",
  reassured: "Reassured",
  made_effort: "Made an effort",
};

export const TONES = [
  "affection", "love", "warmth", "irritation", "anger", "frustration", "sadness", "disappointment",
  "jealousy", "sarcasm", "indifference", "withdrawal", "reassurance", "apology", "playfulness", "anxiety",
] as const;
export type Tone = (typeof TONES)[number];

/** What the AI returns for one day. Evidence is -3..+3 per metric, null when the day says nothing about it. */
export type DayAnalysis = {
  summary: string;
  mood: "warm" | "playful" | "neutral" | "mixed" | "tense" | "cold" | "hostile";
  evidence: Record<Metric, { value: number; note: string; messageIds?: number[] } | null>;
  tones: { tone: Tone; person: Person | "both"; intensity: number }[];
  behaviours: { type: Behaviour; person: Person; messageIds: number[] }[];
};

export type Profile = {
  name: string;
  partnerName: string;
  startedOn: string;
  status: "dating" | "exclusive" | "engaged" | "married" | "complicated" | "ex";
  languages: "english" | "russian" | "both" | "other";
  otherLanguage?: string;
  analyse: "both" | "self" | "partner";
  platform: "telegram" | "whatsapp" | "instagram" | "tiktok" | "other";
  /** The bubble's heart character: what it is called and what it is wearing. */
  pet?: { name: string; wearing: string[]; pos?: { fx: number; fy: number }; tickledAt?: number; rev?: number };
  importantEvents: string;
  knownProblems: string;
  /** How the two of them talk, so playful or sexual messages are read the way they mean them. */
  dynamics?: Dynamic[];
  aboutUs?: string;
};

export const DYNAMICS = ["sexual", "rough_play", "teasing", "swearing", "play_jealousy", "dramatic"] as const;
export type Dynamic = (typeof DYNAMICS)[number];
export const DYNAMIC_INFO: Record<Dynamic, { label: string; forAi: string }> = {
  sexual: { label: "We are very sexual and talk about it openly", forAi: "They are openly and frequently sexual with each other. Explicit talk, sexting, requests and fantasies are wanted by both and are closeness, not pressure." },
  rough_play: { label: "Rough or dominant talk is part of our play", forAi: "Commanding, possessive, rough or degrading language is consensual play between them. It is not control, contempt or a boundary being crossed unless one of them says in earnest that they want it to stop." },
  teasing: { label: "We tease and insult each other for fun", forAi: "They tease, mock and trade insults affectionately. Read these as play unless the other person is plainly hurt." },
  swearing: { label: "We swear a lot, and it is not anger", forAi: "Swearing and mat are their everyday register and do not signal hostility." },
  play_jealousy: { label: "Jealousy is mostly a game for us", forAi: "Possessive and jealous remarks are usually flirtation between them, not suspicion." },
  dramatic: { label: "We are dramatic, big words pass quickly", forAi: "They use dramatic, exaggerated language in the moment (\"всё, я ухожу\", \"ненавижу тебя\") that usually blows over within hours; do not read it literally." },
};

export const STATUS_LABEL: Record<Profile["status"], string> = {
  dating: "Dating",
  exclusive: "Exclusive",
  engaged: "Engaged",
  married: "Married",
  complicated: "Complicated",
  ex: "Ex-partners",
};

/** Three-letter ticker codes for the metrics, as shown in the header and quote board. */
export const METRIC_CODE: Record<Metric, string> = { affection: "AFF", trust: "TRU", communication: "COM", conflict: "CLM", connection: "CON", reconciliation: "REP", intimacy: "INT" };
