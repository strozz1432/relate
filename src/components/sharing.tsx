"use client";

import { Check, Copy } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { Share, ShareRole } from "@/lib/sharing";
import { api, Button, Card, Notice, Segmented } from "./ui";

const ROLES = [{ value: "read" as const, label: "Can view" }, { value: "edit" as const, label: "Can edit" }];

/** Owner's side: make an invite link, see who has access, change or remove it. */
export function Sharing({ initial, partnerName }: { initial: Share[]; partnerName: string }) {
  const [shares, setShares] = useState(initial);
  const [role, setRole] = useState<ShareRole>("read");
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (fn: () => Promise<{ shares: Share[]; path?: string }>) => {
    setBusy(true);
    setError(null);
    try {
      const r = await fn();
      setShares(r.shares);
      if (r.path) { setLink(location.origin + r.path); setCopied(false); }
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  };

  return (
    <Card className="p-6" >
      <h2 id="sharing" className="panel-title scroll-mt-6">Share with {partnerName || "your partner"}</h2>
      <p className="mt-1.5 max-w-[62ch] text-sm leading-relaxed text-mute">
        Make a link and send it yourself, for example in Telegram. Whoever opens it signs in or creates an account and then sees this dashboard, including the messages behind each event. Each link works for one person and does not expire: it stays valid until it is used or you cancel it. Once she has joined, the link is spent and her access stays until you remove it.
      </p>
      <ul className="mt-3 max-w-[62ch] list-disc space-y-1 pl-5 text-sm leading-relaxed text-mute">
        <li><span className="text-paper">Can view</span>: reads everything, changes nothing.</li>
        <li><span className="text-paper">Can edit</span>: also corrects events, adds entries and photos to the timeline, and asks the analyst. Importing, running the analysis, settings and deleting stay with you.</li>
      </ul>

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <Segmented label="Access" value={role} onChange={setRole} options={ROLES} />
        <Button variant="primary" busy={busy} onClick={() => run(() => api("/api/share", { json: { role } }))}>Create invite link</Button>
      </div>

      {link && (
        <div className="mt-4 rounded-2xl bg-ink p-4">
          <p className="text-[13px] font-semibold text-mute">Copy this now. It is not shown again.</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <code className="min-w-0 flex-1 break-all text-[13px] text-paper">{link}</code>
            <Button size="sm" onClick={async () => { await navigator.clipboard.writeText(link); setCopied(true); }}>{copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />} {copied ? "Copied" : "Copy"}</Button>
          </div>
        </div>
      )}
      {error && <Notice tone="error" className="mt-4">{error}</Notice>}

      {shares.length > 0 && (
        <ul className="mt-5 divide-y divide-line border-t border-line">
          {shares.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-3 py-3.5">
              <div className="min-w-0 flex-1">
                <p className="truncate font-bold">{s.memberEmail ?? "Invite not used yet"}</p>
                <p className="text-[13px] font-semibold text-mute">
                  {s.memberEmail ? `Has access since ${new Date((s.acceptedAt ?? s.createdAt) * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}` : `Created ${new Date(s.createdAt * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "long" })}`}
                </p>
              </div>
              <Segmented size="sm" label="Access" value={s.role} onChange={(r) => run(() => api(`/api/share/${s.id}`, { method: "PATCH", json: { role: r } }))} options={ROLES} />
              <Button size="sm" variant="danger" disabled={busy} onClick={() => run(() => api(`/api/share/${s.id}`, { method: "DELETE", json: {} }))}>{s.memberEmail ? "Remove access" : "Cancel invite"}</Button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/** The invited person's side of Settings. */
export function SharedAccess({ ownerName, role, email }: { ownerName: string; role: "read" | "edit"; email: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <Card className="max-w-[720px] p-6">
      <h2 className="panel-title">{ownerName}&rsquo;s bubble</h2>
      <p className="mt-1.5 max-w-[60ch] text-sm leading-relaxed text-mute">
        You are signed in as {email} and {role === "edit" ? "can view and edit" : "can view"} this bubble. {ownerName} controls importing, the analysis and its settings, and can change or remove your access.
      </p>
      <Button variant="danger" className="mt-5" busy={busy} onClick={async () => { setBusy(true); await api("/api/share/accept", { method: "DELETE", json: {} }); router.replace("/bubbles"); router.refresh(); }}>Leave this bubble</Button>
    </Card>
  );
}

export function AcceptInvite({ token }: { token: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      {error && <Notice tone="error" className="mb-4">{error}</Notice>}
      <Button variant="primary" size="lg" className="w-full" busy={busy} onClick={async () => {
        setBusy(true);
        try { await api("/api/share/accept", { json: { token } }); router.replace("/dashboard"); router.refresh(); } catch (e) { setError((e as Error).message); setBusy(false); }
      }}>Open the dashboard</Button>
    </>
  );
}
