import { z } from "zod";
import { HttpError, route } from "@/lib/auth";
import { body, DayString, workspace } from "@/lib/api";
import { describeAiError } from "@/lib/analysis/llm";
import { withAi } from "@/lib/analysis/credentials";
import { generateReport } from "@/lib/reports/generate";

export const POST = route(async (req) => {
  const { conv, profile, state, user } = await workspace(req);
  const { kind, start } = await body(req, z.object({ kind: z.enum(["weekly", "monthly"]), start: DayString }));
  try {
    return Response.json({ id: await withAi(user.id, () => generateReport(conv, profile, kind, start, !!state.aiConsentAt)) });
  } catch (e) {
    throw new HttpError(502, withAi(user.id, () => describeAiError(e)));
  }
});
