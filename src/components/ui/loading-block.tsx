/** Placeholder shown while a page reads the database. */
export function LoadingBlock({ text = "Memuat..." }: { text?: string }) {
  return (
    <div role="status" className="mx-auto w-full max-w-4xl px-5 py-14 sm:px-8">
      <p className="text-sm text-muted">{text}</p>
      <div aria-hidden="true" className="mt-4 animate-pulse space-y-3">
        <div className="h-12 w-2/3 bg-forest/10" />
        <div className="h-4 w-full bg-forest/10" />
        <div className="h-48 w-full bg-forest/10" />
      </div>
    </div>
  );
}
