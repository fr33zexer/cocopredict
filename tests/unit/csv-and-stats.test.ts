import { describe, expect, it } from "vitest";
import { csvCell, neutralizeFormula, parseCsv, toCsv } from "@/lib/data/csv";
import { analyze, describe as describeValues, iqrFence, quantile } from "@/lib/data/stats";

describe("parseCsv", () => {
  it("parses quoted commas, doubled quotes, embedded newlines and CRLF", () => {
    const r = parseCsv('a,b,c\r\n1,"x, y","say ""hi"""\r\n2,"line1\nline2",z\r\n');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.rows.map((x) => x.cells)).toEqual([
      ["a", "b", "c"],
      ["1", "x, y", 'say "hi"'],
      ["2", "line1\nline2", "z"],
    ]);
    expect(r.rows[2]!.line).toBe(3);
  });

  it("skips empty lines but keeps line numbers", () => {
    const r = parseCsv("a,b\n\n1,2\n");
    expect(r.ok && r.rows.map((x) => x.line)).toEqual([1, 3]);
  });

  it("rejects an unterminated quote and a quote inside a value", () => {
    expect(parseCsv('a,b\n1,"oops\n').ok).toBe(false);
    expect(parseCsv("a,b\n1,x\"y\n").ok).toBe(false);
    expect(parseCsv('a,b\n1,"x"y\n').ok).toBe(false);
  });
});

describe("formula injection", () => {
  it.each(["=1+1", "+1", "-1", "@SUM(A1)", "\tcmd", "\rcmd", '=HYPERLINK("http://x")'])("neutralizes %j", (v) => {
    expect(neutralizeFormula(v).startsWith("'")).toBe(true);
    expect(csvCell(v)).not.toMatch(/^[=+\-@\t\r]/);
  });

  it("leaves ordinary text and numbers alone, and quotes where CSV requires", () => {
    expect(csvCell("0.0115")).toBe("0.0115");
    expect(csvCell("a-b")).toBe("a-b");
    expect(csvCell(null)).toBe("");
    expect(csvCell("a,b")).toBe('"a,b"');
    expect(csvCell('x"y')).toBe('"x""y"');
  });

  it("neutralizes before quoting, in toCsv output", () => {
    const out = toCsv(["h"], [["=cmd|' /C calc'!A0"], ["@x,y"]]);
    expect(out).toBe("h\n'=cmd|' /C calc'!A0\n\"'@x,y\"\n");
  });
});

describe("descriptive statistics", () => {
  it("matches hand computed values", () => {
    const d = describeValues([1, 2, 3, 4, 5])!;
    expect(d).toMatchObject({ n: 5, mean: 3, min: 1, q1: 2, median: 3, q3: 4, max: 5 });
    expect(d.sd).toBeCloseTo(Math.sqrt(2.5), 12);
  });

  it("uses linear interpolation for quantiles (type 7)", () => {
    expect(quantile([1, 2, 3, 4], 0.25)).toBeCloseTo(1.75, 12);
    expect(quantile([1, 2, 3, 4], 0.75)).toBeCloseTo(3.25, 12);
  });

  it("has no sd for one value and nothing for none", () => {
    expect(describeValues([7])!.sd).toBeNull();
    expect(describeValues([])).toBeNull();
  });

  it("flags values outside the Tukey fence and never drops a row", () => {
    expect(iqrFence([1, 2, 3])).toBeNull(); // too few values to mean anything
    const rows = [1, 2, 3, 4, 100].map((p, i) => ({ id: String(i), code: `T-${i}`, age: 10 + i, area: 1, production: p }));
    const a = analyze(rows);
    expect(a.n).toBe(5);
    expect(a.points).toHaveLength(5);
    expect(a.points.filter((p) => p.flags.includes("production")).map((p) => p.code)).toEqual(["T-4"]);
    expect(a.points[0]!.impliedYield).toBe(1);
  });
});
