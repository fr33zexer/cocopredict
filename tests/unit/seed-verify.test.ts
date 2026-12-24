import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { compareReferenceToSeed, verifySeed, type SeedManifest } from "@/lib/seed-verify";

const root = path.resolve(import.meta.dirname, "../..");
const manifest = JSON.parse(readFileSync(path.join(root, "data/seed/seed_manifest.json"), "utf8")) as SeedManifest;
const seed = readFileSync(path.join(root, "data/seed", manifest.seed_file));
const enc = (s: string) => new TextEncoder().encode(s);

describe("seed verification (real seed file)", () => {
  it("matches the manifest checksum, header and 26 rows", () => {
    const r = verifySeed(seed, manifest);
    expect(r.errors).toEqual([]);
    expect(r.ok).toBe(true);
    expect(r.sha256).toBe(manifest.sha256);
    expect(r.rows).toHaveLength(26);
    expect(r.rows[0]).toEqual({
      respondentId: "ACEH-001",
      treeAgeYears: "18",
      areaHaAsReported: "0.006",
      productionKgPerYearAsReported: "260",
    });
  });
  it("keeps source values as text (no float rounding)", () => {
    const r = verifySeed(seed, manifest);
    expect(r.rows.map((x) => x.areaHaAsReported)).toContain("0.0045");
  });
  it("agrees with the pilot per-fold reference on ids and actual values (comparison only)", () => {
    const r = verifySeed(seed, manifest);
    const ref = readFileSync(path.join(root, "data/reference/pilot_loocv_predictions.csv"), "utf8");
    expect(compareReferenceToSeed(r.rows, ref)).toEqual([]);
  });
});

describe("seed verification rejects tampering", () => {
  const text = new TextDecoder().decode(seed);
  it("changed value", () => {
    const r = verifySeed(enc(text.replace("ACEH-001,18,", "ACEH-001,19,")), manifest);
    expect(r.ok).toBe(false);
    expect(r.errors.join("\n")).toContain("SHA-256 mismatch");
  });
  it("CRLF line endings", () => {
    const r = verifySeed(enc(text.replace(/\n/g, "\r\n")), manifest);
    expect(r.ok).toBe(false);
    expect(r.errors.join("\n")).toContain("CR characters");
  });
  it("missing row, bad header, duplicate id, non-positive and non-numeric values", () => {
    const lines = text.split("\n");
    const dropOne = [...lines.slice(0, 5), ...lines.slice(6)].join("\n");
    expect(verifySeed(enc(dropOne), manifest).errors.join("\n")).toContain("Row count");
    expect(verifySeed(enc(text.replace("respondent_id", "id")), manifest).errors.join("\n")).toContain("Unexpected header");
    expect(verifySeed(enc(text.replace("ACEH-002", "ACEH-001")), manifest).errors.join("\n")).toContain("duplicate");
    expect(verifySeed(enc(text.replace("ACEH-001,18,0.006,260", "ACEH-001,0,0.006,260")), manifest).errors.join("\n")).toContain("> 0");
    expect(verifySeed(enc(text.replace("ACEH-001,18,0.006,260", "ACEH-001,18,abc,260")), manifest).errors.join("\n")).toContain("> 0");
  });
});
