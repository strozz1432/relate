import { addDays, today } from "../dates";
import type { NormalizedMessage } from "../importers/types";
import type { Behaviour, DayAnalysis, EventCategory, EvidenceType, Metric, Person } from "../types";

// DEMO DATA. A synthetic, scripted conversation between two invented people, with a
// hand-written analysis. Nothing here comes from a real chat or from a live AI call.
// The app labels it as demo data everywhere it appears. The scores shown for it are
// still produced by the real scoring algorithm from this hand-written evidence.

type Line = [Person, string];
type Dialog = { lines: Line[]; affection?: number };
type Mood = "warm" | "playful" | "neutral" | "distant" | "cold";

const S: Person = "self";
const P: Person = "partner";

const POOLS: Record<Mood, Dialog[]> = {
  warm: [
    { lines: [[P, "доброе утро, солнце ☀️"], [S, "доброе 🤍 как спалось?"], [P, "плохо без тебя"], [S, "я тоже соскучился, вечером приеду"]], affection: 0 },
    { lines: [[S, "thinking about you"], [P, "ну вот, теперь я улыбаюсь на совещании"], [S, "good, that was the plan"]], affection: 0 },
    { lines: [[P, "купила тебе тот кофе, который ты любишь"], [S, "ты лучшая, правда"], [P, "знаю 😌"]], affection: 0 },
    { lines: [[S, "как прошла презентация?"], [P, "нормально! спасибо что вчера послушал меня три раза подряд"], [S, "я бы и четвёртый послушал"], [P, "люблю тебя"], [S, "и я тебя"]], affection: 3 },
    { lines: [[P, "miss you already"], [S, "мы виделись час назад 😄"], [P, "and?"], [S, "и я тоже скучаю"]], affection: 0 },
    { lines: [[S, "приготовлю сегодня ужин, не покупай ничего"], [P, "ты серьёзно? 🥹"], [S, "паста, вино, ты"], [P, "лучший план недели"]], affection: 0 },
    { lines: [[P, "спасибо за вчера. мне правда стало легче после разговора"], [S, "всегда. ты можешь мне всё рассказывать"], [P, "я знаю. это редкость"]], affection: 1 },
    { lines: [[S, "спокойной ночи, родная"], [P, "спокойной 🤍 обнимаю"]], affection: 0 },
    { lines: [[P, "посмотри какое небо"], [P, "[photo]"], [S, "красиво. жалко что не вместе смотрим"], [P, "в субботу посмотрим вместе"]] },
    { lines: [[S, "ты сегодня была очень красивая, забыл сказать"], [P, "не забыл, ты сказал дважды"], [S, "значит трижды"]], affection: 0 },
  ],
  playful: [
    { lines: [[P, "ты опять съел мой йогурт"], [S, "это был общий йогурт"], [P, "на нём было написано МОЙ"], [S, "я думал это бренд"], [P, "убью тебя 😂"]] },
    { lines: [[S, "rate my outfit"], [S, "[photo]"], [P, "6/10"], [S, "wow"], [P, "ладно 9, но только из-за куртки"]] },
    { lines: [[P, "кто последний доехал до дома тот моет посуду"], [S, "я уже дома"], [P, "врёшь"], [S, "[photo]"], [P, "ненавижу тебя 😂"]] },
    { lines: [[S, "объясни мне ещё раз правила этой твоей игры"], [P, "в пятый раз?"], [S, "в пятый раз я точно пойму"], [P, "ты безнадёжен и я это обожаю"]] },
    { lines: [[P, "[sticker 😘]"], [S, "[sticker 🙈]"], [P, "идём сегодня на тот фильм?"], [S, "идём. попкорн с меня"]] },
    { lines: [[S, "guess who got the tickets"], [P, "НЕТ"], [S, "да"], [P, "я тебя сейчас расцелую"]] },
  ],
  neutral: [
    { lines: [[S, "ты во сколько сегодня заканчиваешь?"], [P, "в семь наверное"], [S, "ок, заберу тебя"], [P, "давай"]] },
    { lines: [[P, "купи хлеб пожалуйста"], [S, "ок"], [P, "и молоко"], [S, "взял"]] },
    { lines: [[S, "интернет опять отвалился, позвони им?"], [P, "позвонила, завтра придут с 10 до 14"], [S, "спасибо"]] },
    { lines: [[P, "я у мамы до вечера"], [S, "хорошо, передавай привет"], [P, "передам"]] },
    { lines: [[S, "did you book the dentist?"], [P, "да, на четверг"], [S, "👍"]] },
    { lines: [[P, "ключи на полке, не ищи"], [S, "нашёл, спасибо"]] },
  ],
  distant: [
    { lines: [[P, "как день?"], [S, "норм"], [P, "что делал?"], [S, "работал"]] },
    { lines: [[P, "ты придёшь сегодня?"], [S, "не знаю, много работы"], [P, "ладно"]] },
    { lines: [[P, "я соскучилась"], [S, "я тоже. завал просто"], [P, "ты так уже третью неделю говоришь"], [S, "ну что я могу сделать"]] },
    { lines: [[S, "буду поздно"], [P, "опять?"], [S, "да"], [P, "ок."]] },
    { lines: [[P, "может в выходные куда-нибудь съездим?"], [S, "посмотрим"], [P, "это значит нет?"], [S, "это значит посмотрим"]] },
    { lines: [[P, "спокойной ночи"], [S, "спок"]] },
    { lines: [[P, "ты вообще читаешь что я пишу?"], [S, "читаю. просто устал"], [P, "понятно"]] },
  ],
  cold: [
    { lines: [[P, "ты забрал посылку?"], [S, "да"]] },
    { lines: [[S, "я сегодня у Димы останусь"], [P, "ок"]] },
    { lines: [[P, "ключи у меня"], [S, "хорошо"]] },
  ],
};

type Scripted = {
  lines: Line[];
  summary: string;
  mood: DayAnalysis["mood"];
  evidence: Partial<Record<Metric, [number, string]>>;
  behaviours?: { type: Behaviour; person: Person; line: number }[];
  events?: { category: EventCategory; severity: number; confidence: number; evidence: EvidenceType; people: Person[]; title: string; explanation: string; lines: number[] }[];
};

/** {S} and {P} are replaced with the two names from onboarding. */
const SCRIPT: Record<number, Scripted> = {
  45: {
    lines: [[S, "смотри что нашёл"], [S, "билеты в Тбилиси на майские, недорого"], [P, "ты серьёзно??"], [S, "абсолютно. наша первая поездка вдвоём"], [P, "я плачу от счастья. бронируй"], [S, "забронировал ✈️"], [P, "люблю тебя очень"]],
    summary: "{S} booked their first trip together, to Tbilisi. {P} was delighted.",
    mood: "warm",
    evidence: { affection: [3, "{P} said 'люблю тебя очень' after {S} booked the trip"], connection: [3, "They planned their first trip together"], communication: [2, "An excited, fully engaged exchange from both"] },
    behaviours: [{ type: "made_effort", person: S, line: 1 }, { type: "initiated_affection", person: P, line: 6 }],
    events: [{ category: "milestone", severity: 3, confidence: 0.95, evidence: "direct", people: [S, P], title: "Booked a first trip together", explanation: "{S} found and booked tickets to Tbilisi and called it their first trip as a couple. {P} responded with clear joy. Stated directly in the messages.", lines: [1, 3, 5] }],
  },
  70: {
    lines: [[P, "ты где? я стою у ресторана уже 20 минут"], [S, "блин. я забыл. прости, совещание затянулось"], [P, "ты забыл. про мой день рождения."], [S, "я не забыл про день рождения, я забыл про время"], [P, "это одно и то же"], [S, "ну не начинай, я же извинился"], [P, "\"не начинай\"? серьёзно?"], [P, "я поехала домой"], [S, "ну и езжай"], [P, "ок."]],
    summary: "{S} missed {P}'s birthday dinner. {P} was hurt, {S} became defensive, and the exchange ended coldly.",
    mood: "hostile",
    evidence: { conflict: [-3, "{S} missed the birthday dinner and the exchange escalated to 'ну и езжай'"], trust: [-2, "{S} did not show up to a plan they had agreed on"], connection: [-2, "{P} felt forgotten on her birthday"], reconciliation: [-1, "{S}'s apology was followed at once by 'не начинай'"] },
    behaviours: [{ type: "apologised", person: S, line: 1 }, { type: "escalated", person: S, line: 5 }, { type: "withdrew", person: P, line: 7 }],
    events: [
      { category: "broken_promise", severity: 3, confidence: 0.9, evidence: "direct", people: [S], title: "Missed the birthday dinner", explanation: "{P} waited at the restaurant for 20 minutes. {S} wrote that he forgot the time because a meeting ran over. Both describe the same facts, so this is stated directly.", lines: [0, 1, 2] },
      { category: "argument", severity: 3, confidence: 0.9, evidence: "direct", people: [S, P], title: "Argument after the missed dinner", explanation: "{S} apologised, then told {P} 'не начинай'. {P} left for home and {S} replied 'ну и езжай'. The conversation ended unresolved that evening.", lines: [5, 6, 8, 9] },
    ],
  },
  71: {
    lines: [[S, "доброе утро"], [P, "доброе"], [S, "ты ещё злишься?"], [P, "я не злюсь. мне обидно"]],
    summary: "A short, cool exchange the morning after. {P} said she is hurt, not angry.",
    mood: "cold",
    evidence: { communication: [-1, "Replies were short the morning after the argument"], connection: [-1, "{P} said 'мне обидно' and the conversation stopped there"] },
    behaviours: [{ type: "attempted_resolution", person: S, line: 2 }],
  },
  72: {
    lines: [[S, "я был неправ. и вчера, и позавчера"], [S, "ты ждала этот вечер, а я всё испортил и ещё огрызнулся. прости меня"], [P, "спасибо что написал это"], [P, "мне было важно, что ты понимаешь почему я расстроилась"], [S, "понимаю. давай я всё исправлю в субботу? ресторан, цветы, я, вовремя"], [P, "вовремя это главное 😄"], [P, "мир"], [S, "мир 🤍"]],
    summary: "{S} apologised fully for missing the dinner and for snapping. {P} accepted and they made up.",
    mood: "warm",
    evidence: { reconciliation: [3, "{S} took responsibility in his own words and {P} accepted"], conflict: [2, "The argument was closed calmly, with a joke from {P}"], connection: [2, "{P} said it mattered that {S} understood why she was upset"], affection: [1, "They ended on 'мир 🤍'"] },
    behaviours: [{ type: "apologised", person: S, line: 0 }, { type: "attempted_resolution", person: S, line: 4 }, { type: "reassured", person: P, line: 2 }],
    events: [
      { category: "apology", severity: 3, confidence: 0.95, evidence: "direct", people: [S], title: "{S} apologised for the birthday", explanation: "{S} wrote 'я был неправ' and named both the missed dinner and his tone afterwards. A direct, specific apology.", lines: [0, 1] },
      { category: "reconciliation", severity: 3, confidence: 0.9, evidence: "direct", people: [S, P], title: "Made up after the birthday argument", explanation: "{P} thanked {S} for the apology, they agreed a new dinner, and both wrote 'мир'. Stated directly.", lines: [2, 4, 6, 7] },
    ],
  },
  112: {
    lines: [[P, "мы вообще разговариваем последнее время?"], [S, "в смысле"], [P, "в смысле ты отвечаешь одним словом уже недели три"], [S, "у меня дедлайн, я говорил"], [P, "я помню. я просто скучаю по тебе, по нормальному тебе"], [S, "после релиза станет легче"], [P, "ладно"]],
    summary: "{P} said they have barely talked for about three weeks. {S} put it down to a work deadline.",
    mood: "tense",
    evidence: { communication: [-2, "{P} said {S} has answered in single words for about three weeks"], connection: [-2, "{P} said she misses 'нормального тебя'"], affection: [-1, "{P}'s 'я скучаю' got a reply about the release, not about her"] },
    behaviours: [{ type: "attempted_resolution", person: P, line: 0 }, { type: "avoided_topic", person: S, line: 5 }],
    events: [{ category: "distance_period", severity: 3, confidence: 0.7, evidence: "interpretation", people: [S, P], title: "Three weeks of short replies", explanation: "{P} named the pattern herself and {S} did not dispute it, citing a deadline. The messages of the preceding weeks are noticeably shorter from {S}. Whether work is the whole reason is not something the chat can show.", lines: [0, 2, 4] }],
  },
  126: {
    lines: [[P, "ты вчера сказал что был на работе до ночи"], [S, "да"], [P, "Лена выложила сторис из бара. ты там на фоне"], [S, "мы зашли после работы на полчаса всей командой"], [P, "почему ты не сказал?"], [S, "потому что это не важно? это коллеги"], [P, "мне важно что ты говоришь одно а было другое"], [S, "я не врал, я был на работе, а потом на полчаса зашёл в бар"], [P, "кто такая Лена вообще"], [S, "дизайнер из нашей команды. серьёзно, ты сейчас ревнуешь?"], [P, "я сейчас не понимаю что ещё ты считаешь не важным"]],
    summary: "{P} saw {S} in a colleague's bar story after he said he was working late. {S} said the team stopped by for half an hour. {P} asked who Lena is.",
    mood: "tense",
    evidence: { trust: [-2, "{P} said what {S} told her and what happened did not match"], conflict: [-2, "A tense back-and-forth over the bar story"], communication: [-1, "{S} called the omission 'не важно' instead of addressing why it bothered {P}"] },
    behaviours: [{ type: "escalated", person: P, line: 10 }, { type: "avoided_topic", person: S, line: 5 }],
    events: [
      { category: "potential_dishonesty", severity: 3, confidence: 0.45, evidence: "allegation", people: [S], title: "Work late, or at a bar?", explanation: "{P} says {S} told her he worked until night, then appeared in a colleague's bar story. {S} says both are true: he worked late and the team went to a bar for half an hour. The chat cannot show which account is fuller. This is {P}'s concern, not an established lie.", lines: [0, 2, 3, 7] },
      { category: "jealousy", severity: 2, confidence: 0.6, evidence: "interpretation", people: [P], title: "{P} asked who Lena is", explanation: "{P} asked 'кто такая Лена вообще' and {S} asked whether she was jealous. {P} framed her concern as being about honesty rather than about Lena, so reading this as jealousy is an interpretation.", lines: [8, 9, 10] },
    ],
  },
  127: {
    lines: [[S, "ты всю ночь молчала"], [P, "а что говорить"], [S, "ну например что ты мне не доверяешь"], [P, "я доверяла. пока ты не начал решать за меня что мне важно знать"], [S, "это был БАР. с КОЛЛЕГАМИ."], [P, "не ори на меня капсом"], [S, "я не могу так. каждая мелочь превращается в допрос"], [P, "мелочь. ясно."], [P, "может нам вообще не стоит тогда"], [S, "может и не стоит"], [P, "ок"]],
    summary: "The argument continued and escalated. Both said, in the heat of it, that maybe they should not be together.",
    mood: "hostile",
    evidence: { conflict: [-3, "Shouting in capitals, 'допрос', and both saying 'может и не стоит'"], trust: [-2, "{P} said she trusted {S} 'until' he began deciding what she should know"], connection: [-3, "Both questioned whether to stay together"], communication: [-2, "Neither answered the other's actual point"] },
    behaviours: [{ type: "escalated", person: S, line: 4 }, { type: "escalated", person: S, line: 6 }, { type: "withdrew", person: P, line: 10 }],
    events: [
      { category: "serious_disagreement", severity: 4, confidence: 0.9, evidence: "direct", people: [S, P], title: "Fight about honesty and trust", explanation: "A second day of the argument about the bar. {S} called {P}'s questions an interrogation; {P} said he decides for her what she needs to know. It ended without resolution.", lines: [2, 3, 6, 7] },
      { category: "breakup_discussion", severity: 3, confidence: 0.5, evidence: "interpretation", people: [S, P], title: "'Может нам вообще не стоит'", explanation: "{P} wrote 'может нам вообще не стоит тогда' and {S} answered 'может и не стоит'. Said at the peak of an argument, with no plans or follow-up, so it reads as hurt rather than a decision. Confidence is moderate for that reason.", lines: [8, 9] },
    ],
  },
  128: {
    lines: [[S, "я у Димы"], [P, "хорошо"]],
    summary: "Two messages. {S} stayed at a friend's.",
    mood: "cold",
    evidence: { communication: [-2, "Two messages all day, after the fight"], connection: [-2, "{S} stayed elsewhere and neither reached out"] },
    behaviours: [{ type: "withdrew", person: S, line: 0 }],
  },
  131: {
    lines: [[P, "ты живой?"], [S, "да"], [P, "нам надо поговорить. нормально, не в переписке"], [S, "надо. завтра вечером?"], [P, "да"]],
    summary: "After two days of silence {P} reached out and they agreed to talk in person.",
    mood: "mixed",
    evidence: { communication: [1, "{P} broke the silence and {S} agreed to talk"], reconciliation: [1, "Both agreed to talk in person the next evening"] },
    behaviours: [{ type: "attempted_resolution", person: P, line: 2 }],
  },
  132: {
    lines: [[S, "спасибо за сегодня"], [P, "и тебе. мне стало намного легче"], [S, "я понял одну вещь. дело не в баре, а в том что я последний месяц вообще тебя не пускал в свою жизнь. прости"], [P, "да. именно это. спасибо что услышал"], [P, "и ты меня прости. я устроила допрос вместо того чтобы просто сказать что мне одиноко"], [S, "давай договоримся: я говорю где я, без отчётов, просто чтобы ты была в курсе. а ты говоришь мне когда тебе плохо, сразу"], [P, "договорились"], [S, "я тебя люблю. я не хочу это терять"], [P, "я тоже тебя люблю. очень"]],
    summary: "After talking in person, both apologised, named what had really been wrong, and agreed on how to handle it. They said they love each other.",
    mood: "warm",
    evidence: { reconciliation: [3, "Both apologised for their own part and agreed concrete changes"], trust: [2, "{S} offered to keep {P} in the loop and she accepted"], connection: [3, "{S} named the real issue and {P} said 'спасибо что услышал'"], conflict: [3, "A two-day fight was closed fully"], affection: [2, "Both said 'я тебя люблю'"], communication: [2, "Each responded to what the other had actually said"] },
    behaviours: [{ type: "apologised", person: S, line: 2 }, { type: "apologised", person: P, line: 4 }, { type: "attempted_resolution", person: S, line: 5 }, { type: "initiated_affection", person: S, line: 7 }],
    events: [
      { category: "reconciliation", severity: 4, confidence: 0.95, evidence: "direct", people: [S, P], title: "Made up after the worst fight so far", explanation: "They talked in person, then both apologised in the chat. {S} said the problem was shutting {P} out for a month; {P} said she interrogated instead of saying she was lonely. They agreed two concrete habits.", lines: [2, 4, 5, 6] },
      { category: "expression_of_love", severity: 3, confidence: 0.95, evidence: "direct", people: [S, P], title: "'Я не хочу это терять'", explanation: "{S} wrote 'я тебя люблю. я не хочу это терять' and {P} answered in kind, right after the reconciliation.", lines: [7, 8] },
    ],
  },
  150: {
    lines: [[P, "знаешь что я заметила"], [S, "что?"], [P, "ты теперь сам пишешь где ты и когда будешь. каждый день. я не просила напоминать"], [S, "я обещал"], [P, "да. и мне от этого очень спокойно. спасибо"], [S, "мне тоже нравится что ты говоришь когда тебе грустно, а не молчишь"], [P, "мы молодцы?"], [S, "мы молодцы 🤍"]],
    summary: "{P} noticed that {S} has kept the promise from their reconciliation, and thanked him. {S} said the same of her.",
    mood: "warm",
    evidence: { trust: [3, "{P} said {S} keeps his promise daily and it makes her feel calm"], connection: [2, "Each named a change they appreciate in the other"], reconciliation: [2, "The agreement they made after the fight is holding"], affection: [1, "A warm close: 'мы молодцы 🤍'"] },
    behaviours: [{ type: "made_effort", person: S, line: 3 }, { type: "reassured", person: P, line: 4 }],
    events: [{ category: "affection_period", severity: 2, confidence: 0.75, evidence: "direct", people: [S, P], title: "The new habits are holding", explanation: "{P} says {S} now tells her where he is every day without being asked, and {S} says {P} now speaks up when she is sad. Both describe a lasting change since they made up.", lines: [2, 4, 5] }],
  },
  186: {
    lines: [[P, "ты опять опаздываешь?"], [S, "на 10 минут, пробка"], [P, "ты мог написать заранее"], [S, "пишу сейчас"], [P, "..."], [S, "ладно, ты права. надо было написать когда выехал. прости"], [P, "спасибо. жду, не гони"]],
    summary: "{P} was annoyed that {S} was late without warning. {S} agreed and apologised within minutes.",
    mood: "mixed",
    evidence: { conflict: [-1, "Brief irritation about {S} being late without a message"], reconciliation: [2, "{S} agreed he should have written and apologised at once"] },
    behaviours: [{ type: "apologised", person: S, line: 5 }, { type: "reassured", person: P, line: 6 }],
    events: [{ category: "argument", severity: 1, confidence: 0.8, evidence: "direct", people: [S, P], title: "Late again, settled in minutes", explanation: "A small flare-up about lateness. {S} first deflected, then agreed with {P} and apologised. It ended on a caring note from {P}.", lines: [0, 2, 5, 6] }],
  },
  195: {
    lines: [[S, "мама спрашивает, приедем ли мы на её день рождения вдвоём"], [P, "она меня приглашает?"], [S, "она сказала \"привези уже свою девушку, хватит прятать\""], [P, "ой 🥹 конечно приедем"], [S, "тогда официально: знакомство с родителями"], [P, "я волнуюсь и очень рада"]],
    summary: "{S}'s mother invited {P} to her birthday. They agreed to go: {P} will meet his parents.",
    mood: "warm",
    evidence: { connection: [3, "They agreed {P} will meet {S}'s parents"], trust: [2, "{S} brought {P} into his family life"], affection: [1, "{P} said she is nervous and very glad"] },
    behaviours: [{ type: "made_effort", person: S, line: 0 }],
    events: [{ category: "milestone", severity: 3, confidence: 0.95, evidence: "direct", people: [S, P], title: "Meeting the parents", explanation: "{S} passed on his mother's invitation and called it official. {P} accepted warmly. Stated directly.", lines: [0, 4, 5] }],
  },
};

const SILENT = new Set([129, 130]);

function moodFor(i: number, rnd: () => number): Mood {
  if (i >= 105 && i <= 125) return rnd() < 0.75 ? "distant" : "neutral";
  if (i >= 73 && i <= 76) return rnd() < 0.5 ? "warm" : "neutral";
  if (i >= 133 && i <= 140) return rnd() < 0.6 ? "warm" : "neutral";
  const r = rnd();
  if (i < 45) return r < 0.6 ? "warm" : r < 0.85 ? "playful" : "neutral";
  return r < 0.42 ? "warm" : r < 0.68 ? "playful" : "neutral";
}

const MOOD_EVIDENCE: Record<Mood, { mood: DayAnalysis["mood"]; summary: string; evidence: Partial<Record<Metric, [number, string]>> }> = {
  warm: { mood: "warm", summary: "An affectionate, easy day between {S} and {P}.", evidence: { affection: [2, "They exchanged affectionate messages and looked forward to seeing each other"], connection: [1, "Small gestures of care from both"], communication: [1, "Both were engaged and replied in full"] } },
  playful: { mood: "playful", summary: "Teasing and jokes, with plans made along the way.", evidence: { affection: [1, "Teasing in a clearly friendly tone"], communication: [2, "Quick, lively back-and-forth"] } },
  neutral: { mood: "neutral", summary: "Practical messages about the day.", evidence: {} },
  distant: { mood: "cold", summary: "{P} reached out; {S}'s replies were brief.", evidence: { communication: [-1, "{S} answered {P}'s questions in one or two words"], connection: [-1, "{P}'s attempts to connect were not picked up"] } },
  cold: { mood: "cold", summary: "Only a few practical words.", evidence: { communication: [-2, "A handful of one-word messages"], connection: [-1, "No personal exchange at all"] } },
};

function mulberry(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type DemoEvent = { day: string; category: EventCategory; severity: number; confidence: number; evidenceType: EvidenceType; people: Person[]; title: string; explanation: string; refs: string[] };
export type DemoDay = { day: string; analysis: Omit<DayAnalysis, "behaviours"> & { behaviours: { type: Behaviour; person: Person; refs: string[] }[] } };

export const DEMO_DAYS = 200;
export const DEMO_SELF = "demo-self";
export const DEMO_PARTNER = "demo-partner";

export function generateDemo(selfName: string, partnerName: string) {
  const rnd = mulberry(20260412);
  const name = (t: string) => t.replaceAll("{S}", selfName).replaceAll("{P}", partnerName);
  const start = addDays(today(), -DEMO_DAYS);
  const messages: NormalizedMessage[] = [];
  const days: DemoDay[] = [];
  const events: DemoEvent[] = [];
  const pick = <T,>(xs: T[]) => xs[Math.floor(rnd() * xs.length)];

  for (let i = 0; i < DEMO_DAYS; i++) {
    if (SILENT.has(i)) continue;
    const day = addDays(start, i);
    const refs: string[] = [];
    let minute = 8 * 60 + Math.floor(rnd() * 90);
    const push = ([who, text]: Line) => {
      const hh = String(Math.floor(minute / 60) % 24).padStart(2, "0");
      const mm = String(minute % 60).padStart(2, "0");
      const localIso = `${day}T${hh}:${mm}:00`;
      const externalId = `${day}-${refs.length}`;
      messages.push({ externalId, senderId: who === "self" ? DEMO_SELF : DEMO_PARTNER, sentAt: Math.floor(new Date(localIso + "Z").getTime() / 1000), localIso, kind: text.startsWith("[") ? "media" : "text", text });
      refs.push(externalId);
      minute += 1 + Math.floor(rnd() * 6);
    };
    const ev = (e: Partial<Record<Metric, [number, string]>>) =>
      Object.fromEntries((["affection", "trust", "communication", "conflict", "connection", "reconciliation", "intimacy"] as Metric[]).map((m) => [m, e[m] ? { value: e[m]![0], note: name(e[m]![1]) } : null])) as DayAnalysis["evidence"];

    const scripted = SCRIPT[i];
    if (scripted) {
      minute = 19 * 60 + Math.floor(rnd() * 60);
      scripted.lines.forEach(push);
      days.push({ day, analysis: { summary: name(scripted.summary), mood: scripted.mood, evidence: ev(scripted.evidence), tones: [], behaviours: (scripted.behaviours ?? []).map((b) => ({ type: b.type, person: b.person, refs: [refs[b.line]] })) } });
      for (const e of scripted.events ?? []) {
        events.push({ day, category: e.category, severity: e.severity, confidence: e.confidence, evidenceType: e.evidence, people: e.people, title: name(e.title), explanation: name(e.explanation), refs: e.lines.map((l) => refs[l]) });
      }
      continue;
    }

    const mood = moodFor(i, rnd);
    const behaviours: DemoDay["analysis"]["behaviours"] = [];
    const count = mood === "distant" ? 1 + Math.floor(rnd() * 2) : 2 + Math.floor(rnd() * 3);
    const used = new Set<Dialog>();
    for (let k = 0; k < count; k++) {
      const pool = k > 0 && mood !== "distant" && rnd() < 0.35 ? POOLS.neutral : POOLS[mood];
      const dialog = pick(pool);
      if (used.has(dialog)) continue;
      used.add(dialog);
      const base = refs.length;
      dialog.lines.forEach(push);
      if (dialog.affection != null) behaviours.push({ type: "initiated_affection", person: dialog.lines[dialog.affection][0], refs: [refs[base + dialog.affection]] });
      minute += 90 + Math.floor(rnd() * 180);
    }
    const tpl = MOOD_EVIDENCE[mood];
    days.push({ day, analysis: { summary: name(tpl.summary), mood: tpl.mood, evidence: ev(tpl.evidence), tones: [], behaviours } });
  }
  return { messages, days, events, firstDay: start };
}
