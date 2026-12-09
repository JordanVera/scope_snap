import { mark } from "@scopesnap/design-tokens";

export function Mark({ className }: { className?: string }) {
  return (
    <svg viewBox={mark.viewBox} className={className} aria-hidden="true">
      <path fill="currentColor" d={mark.upper} />
      <path fill="currentColor" d={mark.lower} />
      <path fill="currentColor" d={mark.bracketStart} />
      <path fill="currentColor" d={mark.bracketEnd} />
    </svg>
  );
}

export function Lockup() {
  return (
    <span className="inline-flex h-8 min-h-6 items-center gap-2">
      <Mark className="text-primary h-8 w-auto shrink-0" />
      <span className="font-display text-xl leading-none font-bold tracking-tight whitespace-nowrap">
        <span className="text-foreground">Scope</span>
        <span className="text-primary">Snap</span>
      </span>
    </span>
  );
}
