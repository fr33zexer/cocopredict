import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

/** Collapsed section for technical terms and secondary material. Native <details>, so it needs no script. */
export function Disclosure({ title, children, className }: { title: string; children: ReactNode; className?: string }) {
  return (
    <details className={cn("group border-y border-forest/15", className)}>
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-4 py-3 text-sm font-semibold text-forest [&::-webkit-details-marker]:hidden">
        {title}
        <span aria-hidden="true" className="text-xl font-light leading-none group-open:rotate-45">+</span>
      </summary>
      <div className="min-w-0 pb-6 pt-1">{children}</div>
    </details>
  );
}
