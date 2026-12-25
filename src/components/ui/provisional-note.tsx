import { TriangleAlert } from "lucide-react";
import { cn } from "@/lib/cn";

/** The one sentence per page that states the data is provisional. */
export function ProvisionalNote({ className }: { className?: string }) {
  return (
    <p className={cn("flex items-start gap-2 text-sm text-ochre-ink", className)}>
      <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <span>Data provisional, jadi angkanya hanya untuk demonstrasi.</span>
    </p>
  );
}
