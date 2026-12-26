import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { HomePrediction } from "@/components/predict/home-prediction";
import { EmptyState } from "@/components/ui/empty-state";
import { ResultCard, type PredictionDisplay } from "@/components/ui/result-card";
import { StaleBanner } from "@/components/ui/stale-banner";
import { StatusChip } from "@/components/ui/status-chip";
import { explainedVariation, formatNumber } from "@/lib/format";

// Synthetic fixture for isolated rendering tests only. It never reaches the app UI or the database.
const FIXTURE: PredictionDisplay = {
  value: -216.4,
  unit: "kg/tahun (as reported)",
  modelLabel: "model uji v1",
  datasetLabel: "dataset uji",
  typicalError: 877.4,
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
    expect(html).toContain("Data sudah berubah sejak model dilatih");
    expect(html).toContain(">4<");
    expect(html).toContain(">5<");
    expect(html).toContain("Hanya admin");
    expect(renderToStaticMarkup(<StaleBanner runRevision={5} datasetRevision={5} isAdmin />)).toBe("");
    expect(renderToStaticMarkup(<StaleBanner runRevision={4} datasetRevision={5} isAdmin />)).toContain('href="/model"');
  });

  it("result card shows a negative estimate as computed, never clamped, with the warning", () => {
    const html = renderToStaticMarkup(<ResultCard result={FIXTURE} />);
    expect(html).toContain(formatNumber(-216.4, 2)); // "-216,4"
    expect(html).toContain("-216,4");
    expect(html).not.toMatch(/>0 </);
    expect(html).toContain("Estimasi matematis, tidak mungkin secara fisik");
    expect(html).toContain("Rata-rata meleset sekitar 877 kg/tahun (as reported)");
    expect(html).not.toContain("Data provisional");
    expect(html).toContain("Di luar rentang data latih");
    expect(html).toContain("Dibuat dari data lama");
    expect(html).toContain('data-negative="true"');
  });

  it("result card shows warnings only when their condition occurs", () => {
    const plain = { ...FIXTURE, value: 1200, stale: false, extrapolated: false, typicalError: undefined };
    const html = renderToStaticMarkup(<ResultCard result={plain} />);
    expect(html).toContain('data-negative="false"');
    expect(html).not.toContain("Estimasi matematis");
    expect(html).not.toContain("Di luar rentang data latih");
    expect(html).not.toContain("Dibuat dari data lama");
    expect(html).not.toContain("Rata-rata meleset");
  });

  it("result card without a result is an empty state with no number", () => {
    const html = renderToStaticMarkup(<ResultCard result={null} emptyTitle="Belum ada hasil" emptyBody="Tidak ada model." />);
    expect(html).toContain("Belum ada hasil");
    const text = html.replace(/<[^>]*>/g, " ");
    expect(text).not.toMatch(/\d/); // visible text contains no number at all
  });

  it("empty state renders its action as a real link", () => {
    const html = renderToStaticMarkup(<EmptyState title="T" body="B" action={{ href: "/metodologi", label: "Baca" }} />);
    expect(html).toContain('href="/metodologi"');
  });
});

describe("home prediction panel", () => {
  const text = (html: string) => html.replace(/<[^>]*>/g, " ");

  it("says why there is no bar when no model is in use or the data cannot be read, with no number", () => {
    const guest = renderToStaticMarkup(<HomePrediction state={{ kind: "no-model", admin: false }} />);
    expect(guest).toContain("Model belum tersedia.");
    expect(guest).toContain('href="/data"');
    expect(guest).not.toContain("<form");
    const admin = renderToStaticMarkup(<HomePrediction state={{ kind: "no-model", admin: true }} />);
    expect(admin).toContain('href="/model"');
    const broken = renderToStaticMarkup(<HomePrediction state={{ kind: "error" }} />);
    expect(broken).toContain("Data sedang tidak bisa dimuat.");
    for (const html of [guest, admin, broken]) expect(text(html)).not.toMatch(/\d/);
  });

  it("shows the two inputs and no estimate before anything is calculated", () => {
    const ranges = { age: { min: 1, max: 2 }, area: { min: 3, max: 4 } };
    const html = renderToStaticMarkup(<HomePrediction state={{ kind: "ready", datasetId: "x", ranges, areaUnit: "ha as reported" }} />);
    expect(html).toContain("Umur pohon (tahun)");
    expect(html).toContain("Luas lahan (ha)");
    expect(html).not.toContain("Perkiraan hasil setahun");
  });
});

describe("number formatting", () => {
  it("uses the Indonesian decimal comma and plain minus", () => {
    expect(formatNumber(3291.30421029, 2)).toBe("3.291,3");
    expect(formatNumber(-216.40142597, 2)).toBe("-216,4");
    expect(formatNumber(Number.NaN)).toBe("tidak terdefinisi");
  });

  it("states the LOOCV R² as explained variation, and nothing when R² is not positive", () => {
    expect(explainedVariation(0.87812)).toBe("Model menjelaskan sekitar 88% variasi produksi pada validasi silang (R² 0,878). ");
    expect(explainedVariation(-0.2)).toBe("");
    expect(explainedVariation(Number.NaN)).toBe("");
  });
});
