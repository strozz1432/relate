// The bubble's heart: a small character that grows up as the relationship goes well and
// shrinks back when it goes badly. Nothing here is random or stored: its size is worked out
// from the daily scores, from the first scored day to the last, so importing an older history
// grows it through that history, and correcting an event changes it like any score.

export const STAGES = [
  { name: "Newborn", at: 0 },
  { name: "Baby", at: 15 },
  { name: "Kid", at: 45 },
  { name: "Teen", at: 120 },
  { name: "Grown-up", at: 240 },
  { name: "Big heart", at: 400 },
  { name: "Legend", at: 700 },
] as const;

/** Clothes unlock as the heart grows up. `stage` is the first stage that can wear the item. */
export const CLOTHES = [
  { id: "bow", label: "Bow", stage: 0 },
  { id: "bowtie", label: "Bow tie", stage: 1 },
  { id: "cap", label: "Cap", stage: 1 },
  { id: "glasses", label: "Glasses", stage: 2 },
  { id: "scarf", label: "Scarf", stage: 2 },
  { id: "party", label: "Party hat", stage: 3 },
  { id: "shades", label: "Sunglasses", stage: 3 },
  { id: "flower", label: "Flower", stage: 4 },
  { id: "crown", label: "Crown", stage: 5 },
] as const;
export type ClothId = (typeof CLOTHES)[number]["id"];
export const CLOTH_IDS = CLOTHES.map((c) => c.id) as [ClothId, ...ClothId[]];
/** Only one thing fits on the head, and one on the eyes, at a time. */
export const SLOT: Record<ClothId, "head" | "eyes" | "neck"> = { bow: "head", cap: "head", party: "head", flower: "head", crown: "head", glasses: "eyes", shades: "eyes", bowtie: "neck", scarf: "neck" };

export type Mood = "glowing" | "happy" | "okay" | "worried" | "sad";
export type PetState = {
  points: number;
  stage: number;
  /** 0..1 of the way to the next stage; 1 at the last stage. */
  progress: number;
  toNext: number | null;
  mood: Mood;
  bornOn: string;
  days: number;
  /** Change in growth over the last 7 scored days. */
  weekChange: number;
  /** Largest size ever reached, to say when it has shrunk back. */
  peak: number;
};

/** How much one day moves it: nothing at 50, +1 at 75, +2 at 100 and above, down to -2 at 0. */
const dayGrowth = (overall: number) => Math.max(-2, Math.min(2, (overall - 50) / 25));
export const stageOf = (points: number) => STAGES.reduce((s, st, i) => (points >= st.at ? i : s), 0);

export function growPet(rows: { day: string; overall: number }[]): PetState | null {
  if (rows.length === 0) return null;
  let points = 0, peak = 0, weekAgo = 0;
  rows.forEach((r, i) => {
    if (i === rows.length - 7) weekAgo = points;
    points = Math.max(0, points + dayGrowth(r.overall));
    peak = Math.max(peak, points);
  });
  const stage = stageOf(points);
  const next = STAGES[stage + 1];
  const recent = rows.slice(-7);
  const avg = recent.reduce((s, r) => s + r.overall, 0) / recent.length;
  const today = rows[rows.length - 1].overall;
  // The face follows the last week, and drops at once on a bad day.
  const feel = Math.min(avg, today + 8);
  const mood: Mood = feel > 100 ? "glowing" : feel >= 72 ? "happy" : feel >= 58 ? "okay" : feel >= 45 ? "worried" : "sad";
  return {
    points, stage, mood, peak,
    progress: next ? (points - STAGES[stage].at) / (next.at - STAGES[stage].at) : 1,
    toNext: next ? next.at - points : null,
    bornOn: rows[0].day,
    days: rows.length,
    weekChange: points - weekAgo,
  };
}
