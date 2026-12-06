"use client";

import { Fragment, type ReactNode } from "react";
import { useEvidence } from "./evidence";

// Renders the analyst's and reports' text: paragraphs, simple lists, bold, and two kinds of
// link. [#123] opens that message; a date opens that day. Only ids the server confirmed exist
// become links, so a mistyped or invented reference shows as plain text.

const TOKEN = /(\[#\d+(?:\s*,\s*#?\d+)*\]|\b\d{4}-\d{2}-\d{2}\b|\*\*[^*]+\*\*)/g;

export function Cite({ ids }: { ids: number[] }) {
  const { showMessages } = useEvidence();
  if (ids.length === 0) return null;
  return (
    <button onClick={() => showMessages(ids, ids.length === 1 ? "Message" : `${ids.length} messages`)} className="tnum mx-0.5 inline-flex h-[20px] items-center cursor-pointer rounded-full bg-raised px-2 align-[1px] text-2xs font-bold text-mute transition-colors hover:bg-them/20 hover:text-them" aria-label={`Show ${ids.length === 1 ? "the message" : "the messages"} cited here`}>
      {ids.length === 1 ? "message" : `${ids.length} messages`}
    </button>
  );
}

function Inline({ text, valid }: { text: string; valid: Set<number> | null }) {
  const { showDay } = useEvidence();
  const parts = text.split(TOKEN);
  return (
    <>
      {parts.map((part, i): ReactNode => {
        if (i % 2 === 0) return <Fragment key={i}>{part}</Fragment>;
        if (part.startsWith("**")) return <strong key={i} className="font-medium text-paper">{part.slice(2, -2)}</strong>;
        if (part.startsWith("[")) {
          const ids = [...part.matchAll(/\d+/g)].map((m) => Number(m[0])).filter((id) => !valid || valid.has(id));
          return ids.length ? <Cite key={i} ids={ids} /> : null;
        }
        return <button key={i} onClick={() => showDay(part)} className="tnum underline decoration-line-strong underline-offset-4 hover:decoration-paper">{part}</button>;
      })}
    </>
  );
}

export function RichText({ text, validIds }: { text: string; validIds?: number[] | null }) {
  const valid = validIds ? new Set(validIds) : null;
  const blocks: ReactNode[] = [];
  let list: string[] = [];
  const flush = () => {
    if (list.length) blocks.push(<ul key={blocks.length} className="list-disc space-y-1.5 pl-5 marker:text-faint">{list.map((l, i) => <li key={i}><Inline text={l} valid={valid} /></li>)}</ul>);
    list = [];
  };
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    const bullet = line.match(/^(?:[-*•]|\d+[.)])\s+(.*)$/);
    if (bullet) { list.push(bullet[1]); continue; }
    flush();
    if (!line) continue;
    const heading = line.match(/^#{1,4}\s+(.*)$/);
    blocks.push(heading
      ? <h4 key={blocks.length} className="pt-1 font-medium text-paper"><Inline text={heading[1]} valid={valid} /></h4>
      : <p key={blocks.length}><Inline text={line} valid={valid} /></p>);
  }
  flush();
  return <div className="space-y-3 text-[15px] leading-relaxed text-paper/90">{blocks}</div>;
}
