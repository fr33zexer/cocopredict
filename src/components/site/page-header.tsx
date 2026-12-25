import type { ReactNode } from "react";

/**
 * Small capitals label, serif title, a plain-language summary and one compact status line.
 * The status line replaces the old bar that repeated dataset and model state above each page.
 */
export function PageHeader({ label, title, summary, status, children }: {
  label: string;
  title: ReactNode;
  summary?: ReactNode;
  status?: Array<string | false | null | undefined>;
  children?: ReactNode;
}) {
  const items = status?.filter((s): s is string => Boolean(s)) ?? [];
  return (
    <header className="mb-10 border-b border-forest/15 pb-8">
      <p className="eyebrow text-sage-ink">{label}</p>
      <h1 className="mt-3 max-w-3xl font-display text-5xl leading-[1.05] text-forest sm:text-6xl">{title}</h1>
      {summary && <p className="mt-4 max-w-prose text-lg leading-relaxed text-charcoal">{summary}</p>}
      {items.length > 0 && (
        <ul aria-label="Status" className="mt-4 flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted">
          {items.map(item => <li key={item} className="wrap-anywhere">{item}</li>)}
        </ul>
      )}
      {children}
    </header>
  );
}

/** Width and spacing shared by every page except the home page. */
export function PageBody({ children, narrow }: { children: ReactNode; narrow?: boolean }) {
  return (
    <div className={"mx-auto w-full px-5 py-10 sm:px-8 sm:py-14 " + (narrow ? "max-w-4xl" : "max-w-6xl")}>
      {children}
    </div>
  );
}
