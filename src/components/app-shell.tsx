"use client";

import { Coffee, LayoutGrid, LogOut } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { api, cx } from "./ui";
import { Wordmark } from "./wordmark";

const ALL_NAV = [
  { href: "/dashboard", label: "Overview" },
  { href: "/timeline", label: "Timeline" },
  { href: "/analyst", label: "Analyst" },
  { href: "/reports", label: "Reports" },
  { href: "/import", label: "Import" },
  { href: "/settings", label: "Settings" },
];

export function AppShell({ names, isDemo, role, coffee, children }: { names: { self: string; partner: string }; isDemo: boolean; role: "owner" | "edit" | "read"; coffee?: string | null; children: ReactNode }) {
  const NAV = role === "owner" ? ALL_NAV : ALL_NAV.filter((n) => n.href !== "/import");
  const path = usePathname();
  const router = useRouter();
  const signOut = async () => {
    await api("/api/auth/logout", { method: "POST", json: {} });
    router.replace("/login");
    router.refresh();
  };

  // Number keys 1 to 6 switch screens, as long as you are not typing somewhere.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      const item = NAV[Number(e.key) - 1];
      if (item) router.push(item.href);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [router, NAV]);

  return (
    <div className="mx-auto min-h-dvh w-full max-w-[1244px] px-4 pb-28 sm:px-8 lg:pb-16">
      <header className="flex items-center gap-2 py-5">
        <Link href="/bubbles" className="mr-auto" title="All love bubbles"><Wordmark /></Link>
        <nav data-bump className="hidden items-center gap-1 lg:flex" aria-label="Main">
          {NAV.map(({ href, label }) => {
            const on = path.startsWith(href);
            return (
              <Link key={href} href={href} aria-current={on ? "page" : undefined} className={cx("rounded-full px-4 py-2 text-sm font-bold transition-colors", on ? "bg-paper text-ink" : "text-mute hover:bg-panel hover:text-paper")}>
                {label}
              </Link>
            );
          })}
        </nav>
        {coffee && <a href={coffee} target="_blank" rel="noopener noreferrer" title="Buy us a coffee" aria-label="Buy us a coffee" className="ml-1 inline-flex h-10 items-center gap-2 rounded-full bg-you/15 px-3.5 text-sm font-bold text-you transition-colors hover:bg-you/25"><Coffee className="size-4" strokeWidth={2.5} /><span className="hidden xl:inline">Buy us a coffee</span></a>}
        <Link href="/bubbles" title="All love bubbles" aria-label="All love bubbles" className="ml-1 grid size-10 place-items-center rounded-full bg-panel text-mute transition-colors hover:text-paper"><LayoutGrid className="size-4" strokeWidth={2.5} /></Link>
        <button onClick={signOut} title={`Sign out (${names.self} and ${names.partner})`} aria-label="Sign out" className="ml-1 grid size-10 cursor-pointer place-items-center rounded-full bg-panel text-mute transition-colors hover:text-paper">
          <LogOut className="size-4" strokeWidth={2.5} />
        </button>
      </header>

      {role !== "owner" && (
        <p className="mb-5 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl bg-them/[0.1] px-4 py-3 text-sm leading-snug">
          <strong className="rounded-full bg-them px-2.5 py-0.5 text-xs font-extrabold text-ink">{role === "edit" ? "Can edit" : "View only"}</strong>
          <span className="text-paper/90">This is {names.self}&rsquo;s bubble, shared with you. &ldquo;{names.self}&rdquo; and &ldquo;{names.partner}&rdquo; are named as {names.self} set them up.</span>
        </p>
      )}
      {isDemo && (
        <div className="mb-5 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl bg-you/[0.1] px-4 py-3 text-sm leading-snug">
          <strong className="rounded-full bg-you px-2.5 py-0.5 text-xs font-extrabold text-ink">Demo data</strong>
          <span className="text-paper/90">A made-up conversation with a pre-written analysis, not your chat and not live AI output.</span>
          <Link href="/import" className="font-bold text-you underline underline-offset-4">Import your own</Link>
        </div>
      )}
      <main>{children}</main>

      <nav data-bump className="fixed inset-x-3 bottom-3 z-40 grid auto-cols-fr grid-flow-col rounded-full bg-raised p-1.5 shadow-2xl lg:hidden" aria-label="Main">
        {NAV.map(({ href, label }) => {
          const on = path.startsWith(href);
          return (
            <Link key={href} href={href} aria-current={on ? "page" : undefined} className={cx("flex h-10 items-center justify-center rounded-full text-[11px] font-bold", on ? "bg-paper text-ink" : "text-mute")}>
              {label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}

export function PageHeader({ title, lead, action }: { title: string; lead?: ReactNode; action?: ReactNode }) {
  return (
    <header className="mb-6 mt-2 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="page-title">{title}</h1>
        {lead && <p className="mt-2 max-w-[64ch] text-[15px] leading-relaxed text-mute">{lead}</p>}
      </div>
      {action}
    </header>
  );
}
