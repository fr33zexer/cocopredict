import { cleanupTestData, ownerSql, testSlug, type Sql } from "../integration/helpers/db";
import { expect, test, expectNoSidewaysScroll, signIn } from "./helpers";

const email = process.env.TEST_ADMIN_EMAIL;
const password = process.env.TEST_ADMIN_PASSWORD;

const HEADER = "observation_code,period_key,tree_age_years,area_ha,production,production_unit,area_unit,source_locator,notes";
const row = (code: string, age: string, area: string, prod: string, pu = "kg/year as reported") =>
  `${code},annual-as-reported,${age},${area},${prod},${pu},ha,,`;

let owner: Sql | undefined;

test.afterAll(async () => {
  if (!owner) return;
  await cleanupTestData(owner);
  await owner.end({ timeout: 5 });
});

// One flow: a guest reads /data, then the admin creates a private dataset, previews a bad file,
// previews and commits a good one (real DEV Supabase, real build).
test("guest opens /data, then admin previews and commits a CSV import", async ({ page, request }) => {
  test.skip(!email || !password, "TEST_ADMIN_EMAIL / TEST_ADMIN_PASSWORD are not set in .env.local");
  owner = await ownerSql();
  await cleanupTestData(owner);

  // --- guest -------------------------------------------------------------------------------
  await page.goto("/data");
  await expect(page.getByRole("heading", { level: 1, name: "Catatan kebun." })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: /Aceh Barat Daya/ })).toBeVisible();
  await expect(page.getByText("Data provisional")).toHaveCount(0); // limitations live once, on Metodologi
  await expect(page.getByRole("link", { name: "Tentang data ini" })).toHaveAttribute("href", "/metodologi#tentang-data");
  await expect(page.getByTestId("implied-yield-range")).toContainText(/17 sampai 154 ton\/ha\/tahun/);
  await expect(page.getByRole("heading", { name: "Angka ringkas" })).toBeVisible();
  await expect(page.getByRole("img", { name: /Umur pohon dan hasil/ })).toBeVisible();
  await expect(page.getByRole("img", { name: /Luas lahan dan hasil/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Statistik deskriptif" })).toBeHidden(); // technical, closed by default
  await page.locator("summary", { hasText: "Detail teknis" }).click();
  await expect(page.getByRole("heading", { name: "Statistik deskriptif" })).toBeVisible();
  await expect(page.getByRole("row", { name: /ACEH-001/ })).toBeVisible();
  await expect(page.getByText("26 baris data cocok.")).toBeVisible();
  // phone width: the page itself never scrolls sideways and an ID stays on one line
  await page.setViewportSize({ width: 390, height: 844 });
  await expectNoSidewaysScroll(page);
  const oneLine = await page.getByRole("rowheader", { name: "ACEH-001" }).evaluate(el => {
    const range = document.createRange();
    range.selectNodeContents(el);
    return range.getClientRects().length;
  });
  expect(oneLine).toBe(1);
  await page.setViewportSize({ width: 1280, height: 720 });
  // no admin controls for a guest
  await expect(page.getByRole("heading", { name: /Kelola data/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^(Kecualikan|Pulihkan)/ })).toHaveCount(0);
  // a filter works without JavaScript state: status = excluded shows the empty message
  await page.goto("/data?status=excluded");
  await expect(page.getByText("Tidak ada baris data yang cocok dengan pilihan ini.")).toBeVisible();

  // --- admin -------------------------------------------------------------------------------
  await signIn(page, "/data");
  await expect(page.getByRole("heading", { name: /Kelola data \(admin\)/ })).toBeVisible();
  // the demo dataset only offers exclusion and restore
  await expect(page.getByRole("button", { name: "Kecualikan ACEH-001" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Edit ACEH/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Arsipkan ACEH/ })).toHaveCount(0);

  const slug = testSlug("e2e");
  await page.getByText("Buat dataset pribadi baru").click();
  await page.getByLabel("Nama", { exact: true }).fill("Test e2e impor");
  await page.getByLabel("Slug (alamat singkat)").fill(slug);
  await page.getByLabel("Satuan produksi").fill("kg/year as reported");
  await page.getByRole("button", { name: "Buat dataset privat" }).click();
  await expect(page).toHaveURL(new RegExp(`dataset=${slug}`));
  await expect(page.getByRole("heading", { level: 2, name: "Test e2e impor" })).toBeVisible();
  await expect(page.getByText("Dataset ini masih kosong.")).toBeVisible();

  const upload = (name: string, body: string) =>
    page.locator("#import-file").setInputFiles({ name, mimeType: "text/csv", buffer: Buffer.from(body, "utf8") });

  // a file with one invalid row (unit conflict): preview explains it and the save button stays disabled
  await upload("buruk.csv", [HEADER, row("E-1", "10", "0.02", "100"), row("E-2", "11", "0.03", "50", "nuts/year")].join("\n") + "\n");
  await page.getByRole("button", { name: "Pratinjau" }).click();
  const report = page.getByTestId("import-report");
  await expect(report).toContainText("Tidak dapat disimpan");
  await expect(report).toContainText("tidak sama dengan satuan produksi dataset");
  await expect(page.getByRole("button", { name: "Simpan impor" })).toBeDisabled();
  await expect(page.getByText("Dataset ini masih kosong.")).toBeVisible(); // nothing was written

  // a valid file: preview, then commit
  await upload("bagus.csv", [HEADER, row("E-1", "10", "0.02", "100"), row("E-2", "11", "0.03", "0"), row("E-3", "12", "0.04", "300")].join("\n") + "\n");
  await page.getByRole("button", { name: "Pratinjau" }).click();
  await expect(report).toContainText("Siap disimpan");
  await expect(report).toContainText("3 baris, 3 valid, 0 tidak valid, 1 dengan peringatan");
  await expect(page.getByText("Dataset ini masih kosong.")).toBeVisible(); // preview still wrote nothing
  await page.getByRole("button", { name: "Simpan impor" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Tersimpan: 3 baris data" })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Revisi dataset sekarang 2" })).toBeVisible();

  await expect(page.getByRole("row", { name: /E-3/ })).toBeVisible();
  await expect(page.getByText("3 baris data cocok.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Angka ringkas" })).toBeVisible();
  await page.locator("summary", { hasText: "Jejak perubahan" }).click();
  await expect(page.getByText("Impor CSV", { exact: true }).first()).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: "Revisi 2" }).filter({ hasText: "Impor CSV" })).toBeVisible();

  // the private dataset is invisible to a fresh guest context
  // (the `request` fixture has its own cookie jar, so it is a guest)
  const res = await request.get(`/api/datasets/${slug}`);
  expect(res.status()).toBe(404);

  await page.getByRole("button", { name: "Keluar" }).first().click();
});
