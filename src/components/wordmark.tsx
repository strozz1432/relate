/** The two overlapping hearts of the Relate logo. */
export function Hearts({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="2 2 40 36" aria-hidden className={className}>
      <path transform="translate(1 1) rotate(-16 14 15) scale(1.22)" fill="#c49a9d" d="M12 21s-8-5.2-8-11a4.6 4.6 0 0 1 8-3 4.6 4.6 0 0 1 8 3c0 5.8-8 11-8 11z" />
      <path transform="translate(15 11) rotate(12 12 13) scale(1.02)" fill="#f29ca6" fillOpacity="0.86" d="M12 21s-8-5.2-8-11a4.6 4.6 0 0 1 8-3 4.6 4.6 0 0 1 8 3c0 5.8-8 11-8 11z" />
    </svg>
  );
}

export function Wordmark({ className = "", size = "md", dark = false }: { className?: string; size?: "md" | "lg"; dark?: boolean }) {
  const lg = size === "lg";
  return (
    <span className={`inline-flex items-center ${className}`} aria-label="Relate">
      <Hearts className={lg ? "h-[68px] w-[75px]" : "h-[46px] w-[51px]"} />
      <span aria-hidden className={`${dark ? "text-[#3a3038]" : "text-paper"} ${lg ? "-ml-[30px] mt-2 text-[46px]" : "-ml-[21px] mt-1.5 text-[32px]"} relative leading-none`} style={{ fontFamily: "var(--font-script), cursive" }}>relate</span>
    </span>
  );
}
