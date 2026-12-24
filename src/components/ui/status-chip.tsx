import { CircleAlert, CircleCheck, Info, TriangleAlert, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/cn";

export type ChipTone = "provisional" | "stale" | "extrapolation" | "negative" | "active" | "neutral" | "error";

const TONES: Record<ChipTone, { label: string; className: string; Icon: LucideIcon }> = {
  provisional: { label: "Data provisional", className: "bg-ochre-wash text-ochre-ink", Icon: TriangleAlert },
  stale: { label: "Model belum memakai revisi terbaru", className: "bg-ochre-wash text-ochre-ink", Icon: TriangleAlert },
  extrapolation: { label: "Di luar rentang data latih", className: "bg-ochre-wash text-ochre-ink", Icon: TriangleAlert },
  negative: { label: "Estimasi negatif", className: "bg-clay-wash text-clay", Icon: CircleAlert },
  active: { label: "Model aktif", className: "bg-forest text-ivory", Icon: CircleCheck },
  neutral: { label: "Info", className: "bg-white text-muted ring-1 ring-sage", Icon: Info },
  error: { label: "Galat", className: "bg-clay-wash text-clay", Icon: CircleAlert },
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
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold leading-none",
        toneClass,
        className,
      )}
    >
      <Icon aria-hidden="true" className="size-3.5 shrink-0" />
      {label ?? defaultLabel}
    </span>
  );
}
