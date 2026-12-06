// A chat source turns a raw export into this normalised shape. Adding another app means
// writing one more parser that returns ParsedChat; nothing downstream changes.

export type NormalizedMessage = {
  externalId: string;
  senderId: string;
  sentAt: number; // unix seconds
  localIso: string; // YYYY-MM-DDTHH:MM:SS in the exporter's local time
  kind: "text" | "voice" | "media";
  /** Text the analysis may read. Empty for voice messages without a transcript. */
  text: string;
  editedAt?: number;
  replyToExternalId?: string;
};

export type ParsedChat = {
  /** Which app the export came from. Telegram when absent. */
  source?: "telegram" | "whatsapp" | "instagram" | "tiktok";
  externalId: string;
  title: string;
  kind: "personal" | "group" | "other";
  participants: { id: string; name: string; messages: number }[];
  messages: NormalizedMessage[];
  firstIso: string;
  lastIso: string;
  skipped: { service: number; voiceWithoutTranscript: number };
};

export interface ChatImporter {
  id: string;
  label: string;
  /** Throws an Error with a message fit to show the person if the file is not this format. */
  parse(raw: unknown): ParsedChat[];
}
