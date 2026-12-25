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
    <section className="border border-dashed border-sage bg-paper/60 p-6 sm:p-8">
      <h2 className="font-display text-2xl text-forest">{title}</h2>
      <p className="mt-2 max-w-prose text-sm leading-relaxed text-charcoal">{body}</p>
      {children}
      {action && (
        <Link href={action.href} className="link-line mt-3 text-forest">
          {action.label} <span aria-hidden="true">→</span>
        </Link>
      )}
    </section>
  );
}
