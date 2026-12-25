import Link from "next/link";
import { displayName } from "@/lib/format";

/** Switches between the datasets this viewer may see. Renders nothing when there is only one. */
export function DatasetPicker({ label, options, current, base }: {
  label: string;
  options: Array<{ id: string; slug: string; name: string; visibility: "public" | "private" }>;
  current: string;
  base: string;
}) {
  if (options.length < 2) return null;
  return (
    <nav aria-label={label} className="mb-8 flex flex-wrap gap-2 text-sm">
      {options.map(option => (
        <Link key={option.id} href={`${base}?dataset=${encodeURIComponent(option.slug)}`}
          aria-current={option.id === current ? "page" : undefined}
          className="max-w-full border border-forest/30 bg-paper px-4 py-2.5 font-medium text-forest wrap-anywhere aria-[current=page]:border-forest aria-[current=page]:bg-forest aria-[current=page]:text-ivory">
          {displayName(option.name)}{option.visibility === "private" && " (privat)"}
        </Link>
      ))}
    </nav>
  );
}
