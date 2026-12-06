"use client";

import { ArrowDown, ArrowUp, Heart, Minus, Pencil, Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { formatDay, formatMonth } from "@/lib/dates";
import type { Moment } from "@/lib/moments";
import { CATEGORY_INFO, type RelationshipEvent } from "@/lib/types";
import { SeverityDots, useEvidence } from "./evidence";
import { Lightbox, MomentEditor } from "./moments";
import { Button, cx, Segmented } from "./ui";

type Filter = "all" | "ours" | "positive" | "negative" | "shifts" | "review";
const SHIFTS = ["affection_period", "distance_period", "communication_change", "milestone"];
type Item = { day: string; event?: RelationshipEvent; moment?: Moment };

export function Timeline({ events, moments, canEdit, initialFilter }: { events: RelationshipEvent[]; moments: Moment[]; canEdit: boolean; initialFilter: Filter }) {
  const { showEvent, addEvent, names, lastDay } = useEvidence();
  const [filter, setFilter] = useState<Filter>(initialFilter);
  const [dismissed, setDismissed] = useState(false);
  const [editing, setEditing] = useState<{ moment: Moment | null; n: number } | null>(null);
  const [zoom, setZoom] = useState<{ photos: string[]; index: number } | null>(null);
  const nDismissed = events.filter((e) => e.status === "dismissed").length;
  const nReview = events.filter((e) => e.needsReview && e.status === "active").length;

  const months = useMemo(() => {
    const shown: Item[] = filter === "ours" ? [] : events.filter((e) => {
      if (e.status === "dismissed" && !dismissed) return false;
      if (filter === "review") return e.needsReview && e.status === "active";
      if (filter === "shifts") return SHIFTS.includes(e.category);
      if (filter === "all") return true;
      return CATEGORY_INFO[e.category].tone === filter;
    }).map((event) => ({ day: event.day, event }));
    if (filter === "all" || filter === "ours") shown.push(...moments.map((moment) => ({ day: moment.day, moment })));
    shown.sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0));
    const groups = new Map<string, Item[]>();
    for (const it of shown) (groups.get(it.day.slice(0, 7)) ?? groups.set(it.day.slice(0, 7), []).get(it.day.slice(0, 7))!).push(it);
    return [...groups];
  }, [events, moments, filter, dismissed]);

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <Segmented label="Filter" value={filter} onChange={setFilter} options={[
          { value: "all", label: "All" }, { value: "ours", label: `Ours${moments.length ? ` (${moments.length})` : ""}` }, { value: "positive", label: "Positive" }, { value: "negative", label: "Negative" },
          { value: "shifts", label: "Milestones and shifts" }, { value: "review", label: `To check${nReview ? ` (${nReview})` : ""}` },
        ]} />
        {nDismissed > 0 && (
          <label className="flex cursor-pointer items-center gap-2 text-[13px] text-mute">
            <input type="checkbox" className="size-3.5 accent-[var(--color-paper)]" checked={dismissed} onChange={(e) => setDismissed(e.target.checked)} />
            Show {nDismissed} dismissed
          </label>
        )}
        {canEdit && (
          <div className="ml-auto flex flex-wrap gap-2">
            <Button onClick={() => addEvent()} title="An event that counts towards the scores, such as an argument or a milestone"><Plus className="size-4" /> Scored event</Button>
            <Button variant="primary" onClick={() => setEditing({ moment: null, n: Date.now() })}><Heart className="size-4" /> Add a memory</Button>
          </div>
        )}
      </div>

      {months.length === 0 ? (
        <p className="max-w-[60ch] text-[15px] leading-relaxed text-mute">
          {filter === "ours" ? `Nothing of your own here yet.${canEdit ? " Add a memory to start: a trip, a first, a photo." : ""}` : events.length === 0 ? "No events yet. They appear here once the conversation has been analysed, and you can add your own at any time." : filter === "review" ? "Nothing is waiting for your check." : "No events match this filter."}
        </p>
      ) : (
        <ol className="max-w-[860px] space-y-[18px]">
          {months.map(([month, list]) => (
            <li key={month} className="rounded-card bg-panel p-5 sm:p-7">
              <h2 className="panel-title mb-3">{formatMonth(month + "-01")}</h2>
              <ol className="-mx-2">
                {list.map((it) => {
                  if (it.moment) {
                    const m = it.moment;
                    return (
                      <li key={`m-${m.id}`} className="flex items-start gap-4 px-2 py-3">
                        <span className="mt-0.5 grid size-[42px] shrink-0 place-items-center rounded-[14px] bg-violet/15 text-violet"><Heart className="size-[18px]" strokeWidth={3} /></span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-start gap-2">
                            <p className="min-w-0 flex-1 text-[16px] font-bold">{m.title}</p>
                            {canEdit && <button onClick={() => setEditing({ moment: m, n: Date.now() })} aria-label={`Edit ${m.title}`} className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-full text-faint transition-colors hover:bg-raised hover:text-paper"><Pencil className="size-3.5" strokeWidth={2.5} /></button>}
                          </div>
                          <p className="mt-0.5 flex flex-wrap items-center gap-x-3 text-[13px] font-semibold text-mute">
                            <span>Memory</span>
                            <span className="tnum">{formatDay(m.day)}</span>
                            <span className={m.author === "self" ? "text-you" : "text-them"}>added by {names[m.author]}</span>
                          </p>
                          {m.note && <p className="mt-1.5 max-w-[68ch] whitespace-pre-line text-sm leading-relaxed text-mute">{m.note}</p>}
                          {m.photos.length > 0 && (
                            <div className="mt-3 flex flex-wrap gap-2">
                              {m.photos.map((p, i) => (
                                <button key={p} onClick={() => setZoom({ photos: m.photos, index: i })} aria-label={`Open photo ${i + 1} of ${m.photos.length}`} className={cx("cursor-zoom-in overflow-hidden rounded-2xl bg-ink", m.photos.length === 1 ? "h-56 max-w-full sm:h-72" : "size-28 sm:size-36")}>
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img src={`/api/photos/${p}`} alt="" loading="lazy" className={cx("h-full", m.photos.length === 1 ? "w-auto max-w-full object-contain" : "w-full object-cover")} />
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      </li>
                    );
                  }
                  const e = it.event!;
                  const t = CATEGORY_INFO[e.category].tone;
                  const Icon = t === "positive" ? ArrowUp : t === "negative" ? ArrowDown : Minus;
                  return (
                    <li key={e.id} className={cx(e.status === "dismissed" && "opacity-50")}>
                      <button onClick={() => showEvent(e)} className="flex w-full cursor-pointer items-start gap-4 rounded-2xl px-2 py-3 text-left transition-colors hover:bg-raised">
                        <span className={cx("mt-0.5 grid size-[42px] shrink-0 place-items-center rounded-[14px]", t === "positive" ? "bg-up/15 text-up" : t === "negative" ? "bg-down/15 text-down" : "bg-raised text-mute")}><Icon className="size-[18px]" strokeWidth={3} /></span>
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                            <span className={cx("text-[16px] font-bold", e.status === "dismissed" && "line-through")}>{e.title}</span>
                            {e.needsReview && e.status === "active" && <span className="rounded-full bg-you/15 px-2 py-0.5 text-xs font-bold text-you">Check this</span>}
                            {e.source === "user" && <span className="rounded-full bg-raised px-2 py-0.5 text-xs font-bold text-mute">Added by hand</span>}
                            {e.userEdited && e.source === "ai" && <span className="rounded-full bg-raised px-2 py-0.5 text-xs font-bold text-mute">Corrected</span>}
                          </span>
                          <span className="mt-0.5 flex flex-wrap items-center gap-x-3 text-[13px] font-semibold text-mute">
                            <span>{CATEGORY_INFO[e.category].label}</span>
                            <span className="tnum">{formatDay(e.day)}</span>
                            <SeverityDots value={e.severity} />
                            {e.people.length === 1 && <span className={e.people[0] === "self" ? "text-you" : "text-them"}>{names[e.people[0]]}</span>}
                          </span>
                          {e.explanation && <span className="mt-1.5 line-clamp-2 block max-w-[68ch] text-sm leading-relaxed text-mute">{e.explanation}</span>}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ol>
            </li>
          ))}
        </ol>
      )}

      {editing && <MomentEditor key={editing.n} open onClose={() => setEditing(null)} moment={editing.moment} defaultDay={new Date().toLocaleDateString("sv") > lastDay ? new Date().toLocaleDateString("sv") : lastDay} />}
      {zoom && <Lightbox photos={zoom.photos} index={zoom.index} onClose={() => setZoom(null)} onIndex={(index) => setZoom({ ...zoom, index })} />}
    </div>
  );
}
