/** The two overlapping hearts of the Relate logo, for small marks. */
export function Hearts({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="2 2 40 36" aria-hidden className={className}>
      <path transform="translate(1 1) rotate(-16 14 15) scale(1.22)" fill="#c49a9d" d="M12 21s-8-5.2-8-11a4.6 4.6 0 0 1 8-3 4.6 4.6 0 0 1 8 3c0 5.8-8 11-8 11z" />
      <path transform="translate(15 11) rotate(12 12 13) scale(1.02)" fill="#f29ca6" fillOpacity="0.86" d="M12 21s-8-5.2-8-11a4.6 4.6 0 0 1 8-3 4.6 4.6 0 0 1 8 3c0 5.8-8 11-8 11z" />
    </svg>
  );
}

/**
 * The Relate logo. The artwork is drawn for dark backgrounds (white lettering), so on a light
 * surface (`dark`) it sits on its own dark plate.
 */
export function Wordmark({ className = "", size = "md", dark = false }: { className?: string; size?: "md" | "lg"; dark?: boolean }) {
  const lg = size === "lg";
  return (
    <span className={`inline-flex items-center ${dark ? "w-fit self-start rounded-full bg-[#09090a] py-1.5 pl-4 pr-6" : ""} ${className}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/logo.png" alt="Relate" width={332} height={171} draggable={false} className={`${lg ? "h-[72px]" : "h-[54px]"} -my-1 w-auto select-none`} />
    </span>
  );
}
