import Link from "next/link";
import type { ReactNode } from "react";

/** Honest placeholder for a feature or dataset that does not exist yet. Never shows made-up numbers. */
export function EmptyState({
  title,
  body,
  action,
  children,
}: {
  title: string;
  body: string;
  action?: { href: string; label: string };
  children?: ReactNode;
}) {
  return (
    <section className="rounded-lg border border-dashed border-sage bg-white/60 p-6">
      <h2 className="font-display text-xl text-forest">{title}</h2>
      <p className="mt-2 max-w-prose text-sm leading-relaxed text-charcoal">{body}</p>
      {children}
      {action && (
        <Link
          href={action.href}
          className="mt-4 inline-block text-sm font-semibold text-forest underline underline-offset-4"
        >
          {action.label}
        </Link>
      )}
    </section>
  );
}
