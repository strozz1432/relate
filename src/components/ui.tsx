"use client";

import { X } from "lucide-react";
import { useEffect, useRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";

export const cx = (...xs: (string | false | null | undefined)[]) => xs.filter(Boolean).join(" ");

const BUTTON = {
  primary: "bg-paper text-ink hover:bg-white disabled:bg-raised disabled:text-faint",
  secondary: "bg-raised text-paper hover:bg-line-strong disabled:text-faint disabled:hover:bg-raised",
  ghost: "text-mute hover:bg-raised hover:text-paper disabled:text-faint",
  danger: "bg-down/15 text-down hover:bg-down/25 disabled:opacity-50",
};

export function Button({ variant = "secondary", size = "md", className, busy, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof BUTTON; size?: "sm" | "md" | "lg"; busy?: boolean }) {
  return (
    <button
      {...rest}
      disabled={rest.disabled || busy}
      className={cx(
        "inline-flex cursor-pointer items-center justify-center gap-2 rounded-full font-bold transition-colors disabled:cursor-not-allowed",
        size === "sm" ? "h-8 px-3.5 text-[13px]" : size === "lg" ? "h-12 px-6 text-[15px]" : "h-10 px-4.5 text-sm",
        BUTTON[variant],
        className,
      )}
    >
      {busy && <Spinner />}
      {children}
    </button>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <span role="status" aria-label="Working" className={cx("inline-block size-3.5 animate-spin rounded-full border-2 border-current border-r-transparent", className)} />;
}

const FIELD = "w-full rounded-2xl border border-line bg-ink px-4 text-[15px] font-medium text-paper placeholder:text-faint transition-colors hover:border-line-strong focus:border-violet focus:outline-none";

export const Input = (p: InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={cx(FIELD, "h-11", p.className)} />;
export const Textarea = (p: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea {...p} className={cx(FIELD, "py-3 leading-relaxed", p.className)} />;
export const Select = (p: SelectHTMLAttributes<HTMLSelectElement>) => <select {...p} className={cx(FIELD, "h-11 appearance-none bg-[length:16px] bg-[right_14px_center] bg-no-repeat pr-10", p.className)} style={{ backgroundImage: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%239d9fae' stroke-width='2.5'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")" }} />;

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-2 block text-sm font-semibold text-mute">{label}</span>
      {children}
      {hint && <span className="mt-2 block text-[13px] leading-snug text-faint">{hint}</span>}
    </label>
  );
}

export function Segmented<T extends string>({ value, onChange, options, label, size = "md" }: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[]; label: string; size?: "sm" | "md" }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-full bg-ink p-1">
      {options.map((o) => (
        <button
          key={o.value}
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cx("cursor-pointer rounded-full font-bold transition-colors", size === "sm" ? "h-7 px-2.5 text-xs" : "h-8 px-3.5 text-[13px]", value === o.value ? "bg-line-strong text-paper" : "text-faint hover:text-paper")}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <section className={cx("rounded-card bg-panel", className)}>{children}</section>;
}

/** A card with a heading row. */
export function Panel({ title, right, children, className, id }: { title: ReactNode; right?: ReactNode; children: ReactNode; className?: string; id?: string }) {
  return (
    <section id={id} className={cx("rounded-card bg-panel p-6 sm:p-7", className)}>
      <header className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h2 className="panel-title">{title}</h2>
        {right && <div className="flex flex-wrap items-center gap-2">{right}</div>}
      </header>
      {children}
    </section>
  );
}

/** A small living flame, shown when a score runs past 100. */
export function Flame({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={cx("flame", className)} role="img" aria-label="On fire: above 100">
      <defs>
        <linearGradient id="flame-g" x1="0" y1="1" x2="0" y2="0">
          <stop offset="0%" stopColor="#ffd166" />
          <stop offset="55%" stopColor="#ff8a3d" />
          <stop offset="100%" stopColor="#ff4d6d" />
        </linearGradient>
      </defs>
      <path className="flame-outer" fill="url(#flame-g)" d="M12.4 1.5c.6 3.6 5.6 6 5.6 11.6a6 6 0 0 1-12 0c0-2.5 1-4.2 2.3-5.6.2 1.8 1 2.9 2 3.3-.5-3.4.2-6.900 2.1-9.300z" />
      <path className="flame-inner" fill="#fff1c2" d="M12 12.200c.7 1.700 2.400 2.500 2.400 4.600a2.400 2.400 0 0 1-4.800 0c0-1.900 1.500-2.900 2.400-4.600z" />
    </svg>
  );
}

export function Notice({ tone = "neutral", children, className }: { tone?: "neutral" | "warn" | "error"; children: ReactNode; className?: string }) {
  const c = tone === "error" ? "bg-down/[0.12] text-paper" : tone === "warn" ? "bg-you/[0.1] text-paper" : "bg-raised text-mute";
  return <div role={tone === "error" ? "alert" : undefined} className={cx("rounded-2xl px-4 py-3.5 text-sm leading-relaxed", c, className)}>{children}</div>;
}

/** Side panel on desktop, bottom sheet on phones. Closes on Escape and backdrop click. */
export function Drawer({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    ref.current?.focus();
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-end sm:items-stretch">
      <div className="anim-fade absolute inset-0 bg-black/60" onClick={onClose} aria-hidden />
      <div
        ref={ref}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        className={cx("anim-drawer relative flex max-h-[88dvh] w-full flex-col rounded-t-[28px] bg-panel shadow-2xl outline-none sm:my-3 sm:mr-3 sm:max-h-none sm:rounded-[28px]", wide ? "sm:w-[560px]" : "sm:w-[460px]")}
      >
        <header className="flex items-center justify-between gap-4 px-6 pb-2 pt-5">
          <div className="min-w-0 text-sm font-bold text-mute">{title}</div>
          <button onClick={onClose} aria-label="Close" className="-mr-1.5 grid size-9 cursor-pointer place-items-center rounded-full bg-raised text-mute hover:text-paper">
            <X className="size-4" strokeWidth={2.5} />
          </button>
        </header>
        <div className="scroll-quiet flex-1 overflow-y-auto px-6 pb-6 pt-2">{children}</div>
      </div>
    </div>
  );
}

export async function api<T = unknown>(path: string, init?: { method?: string; json?: unknown }): Promise<T> {
  const res = await fetch(path, {
    method: init?.method ?? (init?.json !== undefined ? "POST" : "GET"),
    headers: init?.json !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: init?.json !== undefined ? JSON.stringify(init.json) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error((data as { error?: string }).error ?? "The request failed."), { status: res.status, data });
  return data as T;
}
