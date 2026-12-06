import type { Profile } from "@/lib/types";

export const EMPTY_PROFILE: Profile = {
  name: "", partnerName: "", startedOn: "", status: "dating", languages: "both", otherLanguage: "",
  analyse: "both", platform: "telegram", importantEvents: "", knownProblems: "", dynamics: [], aboutUs: "",
};

export const STATUS_OPTIONS: { value: Profile["status"]; label: string }[] = [
  { value: "dating", label: "Dating" }, { value: "exclusive", label: "Exclusive" }, { value: "engaged", label: "Engaged" },
  { value: "married", label: "Married" }, { value: "complicated", label: "Complicated" }, { value: "ex", label: "Ex-partners" },
];
export const LANGUAGE_OPTIONS: { value: Profile["languages"]; label: string }[] = [
  { value: "english", label: "English" }, { value: "russian", label: "Russian" }, { value: "both", label: "Both" }, { value: "other", label: "Other" },
];
export const PLATFORM_OPTIONS: { value: Profile["platform"]; label: string; note?: string }[] = [
  { value: "telegram", label: "Telegram" },
  { value: "whatsapp", label: "WhatsApp" },
  { value: "instagram", label: "Instagram" },
  { value: "tiktok", label: "TikTok" },
  { value: "other", label: "Other", note: "Import isn't available yet" },
];
export const analyseOptions = (p: Profile): { value: Profile["analyse"]; label: string }[] => [
  { value: "both", label: "Both of us" },
  { value: "self", label: p.name ? `Only me (${p.name})` : "Only me" },
  { value: "partner", label: p.partnerName ? `Only ${p.partnerName}` : "Only my partner" },
];
