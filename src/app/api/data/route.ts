import { requireOwner } from "@/lib/auth";
import { deleteOwnerPhotoFiles } from "@/lib/moments";
import { z } from "zod";
import { endSession, route } from "@/lib/auth";
import { body, session } from "@/lib/api";
import { deleteAccount, deleteBubble, deleteConversations, getConversation } from "@/lib/store";
import { cancelJob } from "@/lib/analysis/engine";
import { db } from "@/lib/db";

// Deleting is immediate and permanent: rows are removed, then the database file is compacted
// so the deleted ciphertext does not linger in free pages.
export const DELETE = route(async (req) => {
  const { user } = await session(req);
  requireOwner(user);
  const { scope } = await body(req, z.object({ scope: z.enum(["conversation", "bubble", "account"]) }));
  // A reading in progress would keep sending messages to the AI after they were deleted here.
  const conv = getConversation(user.id);
  if (conv) cancelJob(conv.id);
  if (scope === "conversation") deleteConversations(user.id);
  else if (scope === "bubble") {
    deleteOwnerPhotoFiles(user.id);
    deleteBubble(user.id);
  } else {
    deleteOwnerPhotoFiles(user.id);
    deleteAccount(user.id);
    await endSession();
  }
  db().exec("VACUUM");
  return Response.json({ ok: true });
});
