import { requireOwner } from "@/lib/auth";
import { HttpError, route } from "@/lib/auth";
import { session } from "@/lib/api";
import { loadDemo } from "@/lib/demo/load";

export const POST = route(async (req) => {
  const { user, state, conv } = await session(req);
  requireOwner(user);
  if (!state) throw new HttpError(409, "Finish onboarding first.");
  if (conv && !conv.isDemo) throw new HttpError(409, "Delete your imported conversation in Settings before loading the demo.");
  loadDemo(user.id, state.profile);
  return Response.json({ ok: true });
});
