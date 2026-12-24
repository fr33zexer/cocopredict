import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { EmptyState } from "@/components/ui/empty-state";
import { ResultCard, type PredictionDisplay } from "@/components/ui/result-card";
import { StaleBanner } from "@/components/ui/stale-banner";
import { StatusChip } from "@/components/ui/status-chip";
import { formatNumber } from "@/lib/format";

// Synthetic fixture for isolated rendering tests only. It never reaches the app UI or the database.
const FIXTURE: PredictionDisplay = {
  value: -216.4,
  unit: "kg/tahun (as reported)",
  modelLabel: "model uji v1",
  datasetLabel: "dataset uji",
  provisional: true,
  stale: true,
  extrapolated: true,
  breakdown: { intercept: -778.28, ageTerm: -324.05, areaTerm: 885.93 },
};

describe("status components", () => {
  it("chip pairs an icon with words", () => {
    const html = renderToStaticMarkup(<StatusChip tone="provisional" />);
    expect(html).toContain("Data provisional");
    expect(html).toContain("<svg");
    expect(html).toContain('aria-hidden="true"');
  });

  it("stale banner explains both revisions, and renders nothing when they match", () => {
    const html = renderToStaticMarkup(<StaleBanner runRevision={4} datasetRevision={5} isAdmin={false} />);
    expect(html).toContain("Model belum memakai revisi terbaru");
    expect(html).toContain(">4<");
    expect(html).toContain(">5<");
    expect(html).toContain("Hanya admin");
    expect(renderToStaticMarkup(<StaleBanner runRevision={5} datasetRevision={5} isAdmin />)).toBe("");
    expect(renderToStaticMarkup(<StaleBanner runRevision={4} datasetRevision={5} isAdmin />)).toContain("/app/models");
  });

  it("result card shows a negative estimate as computed, never clamped, with the warning", () => {
    const html = renderToStaticMarkup(<ResultCard result={FIXTURE} />);
    expect(html).toContain(formatNumber(-216.4, 2)); // "-216,4"
    expect(html).toContain("-216,4");
    expect(html).not.toMatch(/>0 </);
    expect(html).toContain("Estimasi matematis, tidak mungkin secara fisik");
    expect(html).toContain("Data provisional");
    expect(html).toContain("Di luar rentang data latih");
    expect(html).toContain("Model belum memakai revisi terbaru");
    expect(html).toContain('data-negative="true"');
  });

  it("result card without a result is an empty state with no number", () => {
    const html = renderToStaticMarkup(<ResultCard result={null} emptyTitle="Belum ada hasil" emptyBody="Tidak ada model." />);
    expect(html).toContain("Belum ada hasil");
    const text = html.replace(/<[^>]*>/g, " ");
    expect(text).not.toMatch(/\d/); // visible text contains no number at all
  });

  it("empty state renders its action as a real link", () => {
    const html = renderToStaticMarkup(<EmptyState title="T" body="B" action={{ href: "/app/methodology", label: "Baca" }} />);
    expect(html).toContain('href="/app/methodology"');
  });
});

describe("number formatting", () => {
  it("uses the Indonesian decimal comma and plain minus", () => {
    expect(formatNumber(3291.30421029, 2)).toBe("3.291,3");
    expect(formatNumber(-216.40142597, 2)).toBe("-216,4");
    expect(formatNumber(Number.NaN)).toBe("tidak terdefinisi");
  });
});
