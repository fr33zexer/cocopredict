import { CircleAlert, CircleCheck, Info, TriangleAlert, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/cn";

export type ChipTone = "provisional" | "stale" | "extrapolation" | "negative" | "active" | "neutral" | "error";

const TONES: Record<ChipTone, { label: string; className: string; Icon: LucideIcon }> = {
  provisional: { label: "Data provisional", className: "border border-ochre-ink/35 bg-ochre-wash text-ochre-ink", Icon: TriangleAlert },
  stale: { label: "Dibuat dari data lama", className: "border border-ochre-ink/35 bg-ochre-wash text-ochre-ink", Icon: TriangleAlert },
  extrapolation: { label: "Di luar rentang data latih", className: "border border-ochre-ink/35 bg-ochre-wash text-ochre-ink", Icon: TriangleAlert },
  negative: { label: "Hasil negatif", className: "border border-clay/45 bg-paper text-clay", Icon: CircleAlert },
  active: { label: "Dipakai", className: "bg-forest text-ivory", Icon: CircleCheck },
  neutral: { label: "Info", className: "border border-forest/25 bg-paper text-charcoal", Icon: Info },
  error: { label: "Galat", className: "border border-clay/45 bg-clay-wash text-clay", Icon: CircleAlert },
};

/**
 * Status is never carried by colour alone: every chip pairs an icon with words.
 * The default label can be overridden, the icon and tone cannot be dropped.
 */
export function StatusChip({
  tone,
  label,
  className,
}: {
  tone: ChipTone;
  label?: string;
  className?: string;
}) {
  const { label: defaultLabel, className: toneClass, Icon } = TONES[tone];
  return (
    <span
      data-tone={tone}
      className={cn("inline-flex items-center gap-1.5 px-2 py-1 text-xs font-semibold leading-tight", toneClass, className)}
    >
      <Icon aria-hidden="true" className="size-3.5 shrink-0" />
      {label ?? defaultLabel}
    </span>
  );
}
