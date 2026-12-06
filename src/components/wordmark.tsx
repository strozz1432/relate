export function Wordmark({ className = "" }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      <span aria-hidden className="size-[26px] rounded-full" style={{ background: "conic-gradient(from 200deg, var(--color-rose), var(--color-violet), var(--color-them), var(--color-rose))" }} />
      <span className="text-[17px] font-extrabold tracking-[-0.01em] text-paper">Relationship OS</span>
    </span>
  );
}
