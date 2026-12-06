"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, Button, Card, Notice } from "./ui";

export function DemoLoader() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Card className="p-6">
      <h2 className="panel-title">Look around with demo data first</h2>
      <p className="mt-1.5 max-w-[64ch] text-[15px] leading-relaxed text-mute">Loads a made-up, 200-day conversation in Russian and English with a pre-written analysis. It is labelled as demo data on every screen and is replaced when you import your own chat.</p>
      {error && <Notice tone="error" className="mt-3">{error}</Notice>}
      <Button className="mt-4" busy={busy} onClick={async () => {
        setBusy(true);
        try { await api("/api/demo", { json: {} }); router.push("/dashboard"); router.refresh(); } catch (e) { setError((e as Error).message); setBusy(false); }
      }}>Load the demo conversation</Button>
    </Card>
  );
}
