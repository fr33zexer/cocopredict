import type postgres from "postgres";
import { verifySeed, type SeedManifest, type SeedRow } from "./seed-verify";

/**
 * Idempotent database seed of the provisional Aceh demo dataset.
 *  - Verifies the file SHA-256 against the manifest first; nothing is written on mismatch.
 *  - Inserts only what is missing (by dataset slug and observation_code + period_key).
 *  - Never updates an existing row: an admin's exclusion or other working-set change survives a rerun.
 *  - If an existing seed row differs from the file, the run aborts (values are immutable, never overwritten).
 *  - Writes one `seed` data_event, in the same transaction, only when something was inserted.
 */

export const DEMO_SLUG = "aceh-demo";
export const DEMO_PERIOD_KEY = "annual-as-reported";
const ORIGINAL_PDF_CITATION = "Alghifari (2026), Lampiran 2, halaman PDF 110";

// Any postgres.js client; the seed only uses plain tagged queries and transactions.
type Sql = postgres.Sql<{}>; // eslint-disable-line @typescript-eslint/no-empty-object-type

export type SeedOutcome = {
  datasetId: string;
  datasetCreated: boolean;
  rowsInserted: number;
  rowsExisting: number;
  revision: number;
  eventWritten: boolean;
};

export class SeedError extends Error {}

export function verifiedSeed(bytes: Uint8Array, manifest: SeedManifest): { rows: SeedRow[]; sha256: string } {
  const r = verifySeed(bytes, manifest);
  if (!r.ok) throw new SeedError(`Seed verification failed:\n${r.errors.join("\n")}`);
  return { rows: r.rows, sha256: r.sha256 };
}

type ManifestExtra = SeedManifest & { source: string; source_url: string; original_pdf_sha256: string };

/** `slug` is only overridden by tests (a `test-` slug, cleaned up afterwards); the app always uses DEMO_SLUG. */
export async function seedDemoDataset(
  sql: Sql,
  bytes: Uint8Array,
  manifest: ManifestExtra,
  slug: string = DEMO_SLUG,
): Promise<SeedOutcome> {
  const { rows, sha256 } = verifiedSeed(bytes, manifest); // throws before any write

  return sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtext('cocopredict_seed'))`;

    const found = await tx<{ id: string; revision: number }[]>`
      select id, revision from app.datasets where slug = ${slug}`;
    let datasetId: string;
    let revision: number;
    let datasetCreated = false;
    if (found[0]) {
      datasetId = found[0].id;
      revision = found[0].revision;
      const meta = await tx<{ mode: string; source_sha256: string | null }[]>`
        select mode, source_sha256 from app.datasets where id = ${datasetId}`;
      if (meta[0]!.mode !== "demo" || meta[0]!.source_sha256 !== sha256) {
        throw new SeedError("Existing dataset 'aceh-demo' does not match this seed (mode or checksum). Nothing was changed.");
      }
    } else {
      const [d] = await tx<{ id: string; revision: number }[]>`
        insert into app.datasets
          (slug, name, description, mode, visibility, quality_state, quality_notes,
           production_unit, area_unit, observation_level, period_definition, age_definition,
           period_key, source_title, source_url, source_locator, source_sha256)
        values
          (${slug}, 'Aceh Barat Daya (demo, provisional)',
           ${"26 observasi sekunder aktual dari penelitian Alghifari (2026), ID dipseudonimkan. Nilai dan satuan sesuai sumber."},
           'demo', 'public', 'provisional',
           ${"Provisional. Skala satuan luas dan definisi produksi belum terverifikasi. Hanya untuk demonstrasi; persetujuan owner diperlukan sebelum publikasi publik."},
           ${"kg/year as reported"}, ${"ha as reported"},
           ${"Satu baris per responden (ID pseudonim)"},
           ${"Produksi selama satu tahun menurut naskah sumber (annual-as-reported). Definisi produk belum dikonfirmasi."},
           ${"Umur tanaman kelapa dalam tahun, bukan umur petani."},
           ${DEMO_PERIOD_KEY}, ${ORIGINAL_PDF_CITATION}, ${manifest.source_url},
           ${manifest.source}, ${sha256})
        returning id, revision`;
      datasetId = d!.id;
      revision = d!.revision;
      datasetCreated = true;
    }

    const existing = await tx<{ observation_code: string; tree_age_years: string; area_ha: string; production: string }[]>`
      select observation_code, tree_age_years::text, area_ha::text, production::text
      from app.observations where dataset_id = ${datasetId} and period_key = ${DEMO_PERIOD_KEY}`;
    const byCode = new Map(existing.map((e) => [e.observation_code, e]));

    // Existing seed rows must still equal the file. Compared as numbers, never rewritten.
    for (const r of rows) {
      const e = byCode.get(r.respondentId);
      if (!e) continue;
      if (
        Number(e.tree_age_years) !== Number(r.treeAgeYears) ||
        Number(e.area_ha) !== Number(r.areaHaAsReported) ||
        Number(e.production) !== Number(r.productionKgPerYearAsReported)
      ) {
        throw new SeedError(`Seed row ${r.respondentId} in the database differs from the verified file. Aborted, nothing was changed.`);
      }
    }

    let inserted = 0;
    for (const [i, r] of rows.entries()) {
      if (byCode.has(r.respondentId)) continue;
      await tx`
        insert into app.observations
          (dataset_id, observation_code, period_key, tree_age_years, area_ha, production, origin, source_locator, row_status)
        values
          (${datasetId}, ${r.respondentId}, ${DEMO_PERIOD_KEY}, ${r.treeAgeYears}::numeric, ${r.areaHaAsReported}::numeric,
           ${r.productionKgPerYearAsReported}::numeric, 'seed_actual', ${`${manifest.seed_file} baris ${i + 2}`}, 'included')`;
      inserted++;
    }

    let eventWritten = false;
    if (inserted > 0) {
      if (!datasetCreated) {
        // Rows were added to an existing dataset: the working set changed, so the revision moves.
        const [u] = await tx<{ revision: number }[]>`
          update app.datasets set revision = revision + 1 where id = ${datasetId} returning revision`;
        revision = u!.revision;
      }
      await tx`
        insert into app.data_events (dataset_id, actor_id, revision, event_type, reason, change_summary_json)
        values (${datasetId}, null, ${revision}, 'seed', 'Seed provisional dataset demo',
          ${tx.json({
            citation: ORIGINAL_PDF_CITATION,
            source_url: manifest.source_url,
            source_note: manifest.source,
            seed_file: manifest.seed_file,
            seed_file_sha256: sha256,
            original_pdf_sha256: manifest.original_pdf_sha256,
            rows_inserted: inserted,
            row_count_file: rows.length,
            status: "provisional",
          })})`;
      eventWritten = true;
    }

    return {
      datasetId,
      datasetCreated,
      rowsInserted: inserted,
      rowsExisting: existing.length,
      revision,
      eventWritten,
    };
  }) as Promise<SeedOutcome>;
}
