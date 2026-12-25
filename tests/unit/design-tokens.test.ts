import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(path.resolve(import.meta.dirname, "../../src/app/globals.css"), "utf8");

function token(name: string): string {
  const m = css.match(new RegExp(`--color-${name}:\\s*(#[0-9a-fA-F]{6})`));
  if (!m) throw new Error(`token --color-${name} not found in globals.css`);
  return m[1]!;
}

function luminance(hex: string): number {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const lin = c.map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * lin[0]! + 0.7152 * lin[1]! + 0.0722 * lin[2]!;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

// [foreground, background, documented contrast ratio]
const PAIRS: Array<[string, string, number]> = [
  ["forest", "ivory", 10.8],
  ["charcoal", "ivory", 12.99],
  ["ochre-ink", "ivory", 6.38],
  ["ochre-ink", "ochre-wash", 5.6],
  ["clay", "ivory", 6.23],
  ["clay", "clay-wash", 5.31],
  ["sage-ink", "ivory", 5.35],
  ["muted", "ivory", 5.44],
  ["ivory", "forest", 10.8],
  ["ochre-lite", "forest", 4.51],
  ["sage", "forest", 4.65],
  // cards, forms and the prediction bar sit on "paper"
  ["charcoal", "paper", 13.93],
  ["forest", "paper", 11.58],
  ["muted", "paper", 5.84],
  ["clay", "paper", 6.68],
  ["ochre-ink", "paper", 6.84],
  // small print inside a negative or a stale result
  ["muted", "clay-wash", 4.64],
  ["charcoal", "clay-wash", 11.08],
  ["charcoal", "ochre-wash", 11.41],
];

describe("design tokens", () => {
  it("defines the base palette", () => {
    expect(token("forest")).toBe("#173d32");
    expect(token("ivory")).toBe("#f5f3eb");
    expect(token("ochre")).toBe("#b78043");
    expect(token("paper")).toBe("#fcfbf6");
  });

  it.each(PAIRS)("%s on %s reaches WCAG AA for normal text (>= 4.5)", (fg, bg, claimed) => {
    const ratio = contrast(token(fg), token(bg));
    expect(ratio).toBeGreaterThanOrEqual(4.5);
    expect(Math.abs(ratio - claimed)).toBeLessThan(0.02); // matches the report's figure
  });

  it("documents the known non-text-safe colours", () => {
    expect(contrast(token("sage"), token("ivory"))).toBeLessThan(3); // lines/fills only
    expect(contrast(token("ochre"), token("ivory"))).toBeLessThan(4.5); // large fill/icon only
  });
});
