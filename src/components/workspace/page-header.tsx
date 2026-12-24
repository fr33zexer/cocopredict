import type { ReactNode } from "react";

export function PageHeader({ title, lead, children }: { title: string; lead?: string; children?: ReactNode }) {
  return (
    <header className="mb-8">
      <h1 className="font-display text-3xl text-forest sm:text-4xl">{title}</h1>
      {lead && <p className="mt-3 max-w-prose text-base leading-relaxed text-charcoal">{lead}</p>}
      {children}
    </header>
  );
}
