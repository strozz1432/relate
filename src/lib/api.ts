import { z } from "zod";
import { HttpError, requireUserApi, type User } from "./auth";
import { getConversation, getProfile, type Conversation, type ProfileState } from "./store";

export async function session(req: Request): Promise<{ user: User; state: ProfileState | null; conv: Conversation | null }> {
  const user = await requireUserApi(req);
  return { user, state: getProfile(user.id), conv: getConversation(user.id) };
}

/** Like session(), for routes that need an onboarded account with an imported conversation. */
export async function workspace(req: Request) {
  const s = await session(req);
  if (!s.state) throw new HttpError(409, "Finish onboarding first.");
  if (!s.conv) throw new HttpError(409, "Import a conversation first.");
  return { user: s.user, state: s.state, profile: s.state.profile, conv: s.conv };
}

export async function body<T extends z.ZodType>(req: Request, schema: T): Promise<z.infer<T>> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    throw new HttpError(400, "The request body is not valid JSON.");
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw new HttpError(400, parsed.error.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; "));
  return parsed.data;
}

export const DayString = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
