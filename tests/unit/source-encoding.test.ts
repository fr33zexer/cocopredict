import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "../..");
const SKIP = new Set(["node_modules", ".next", ".git", "_local", "test-results", "playwright-report"]);

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = path.join(dir, name);
    // Only the top-level data folder holds source files; src/**/data is application code.
    if (SKIP.has(name) || p === path.join(root, "data")) return [];
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

const TEXT = /\.(ts|tsx|mts|mjs|css|sql|md|json)$/;
// UTF-8 text decoded as Windows-1252 and saved again shows up as these lead characters.
const MOJIBAKE = /[\u00C2\u00C3\u00C5][\u0080-\u00BF\u0152\u0153\u0160\u0161\u0178\u017D\u017E\u0192\u02C6\u02DC\u2013\u2014\u2018-\u201E\u2020-\u2022\u2026\u2030\u2039\u203A\u20AC\u2122]|\u00E2[\u0080-\u00BF\u201A\u20AC\u2013\u2014\u2018-\u201E\u2020-\u2022\u2026\u2030\u2039\u203A\u2122]/;

describe("source files", () => {
  const files = walk(root).filter((f) => TEXT.test(f) && !f.endsWith("package-lock.json"));

  it("scans a meaningful number of files", () => {
    expect(files.length).toBeGreaterThan(40);
  });

  it("are valid UTF-8 without BOM and without mojibake", () => {
    const decoder = new TextDecoder("utf-8", { fatal: true });
    const bad: string[] = [];
    for (const f of files) {
      const bytes = readFileSync(f);
      const rel = path.relative(root, f);
      if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) bad.push(`${rel}: BOM`);
      let text: string;
      try {
        text = decoder.decode(bytes);
      } catch {
        bad.push(`${rel}: invalid UTF-8`);
        continue;
      }
      if (MOJIBAKE.test(text)) bad.push(`${rel}: mojibake`);
    }
    expect(bad).toEqual([]);
  });
});
