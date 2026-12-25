import path from "node:path";
import { cleanupTestData, countTestRows, ownerSql, requireEnv, testSlug } from "../integration/helpers/db";
import { modelCsv, unit } from "../integration/helpers/model-data";
import { expect, test } from "./helpers";
import type { Page } from "@playwright/test";

/** The demonstration path from the roadmap, driven only through the UI, on a disposable test- dataset. */
test("demo journey: guest, admin data and model lifecycle, immutable history, logout", async ({ page }) => {
  test.setTimeout(480_000);
  const owner = await ownerSql();
  const slug = testSlug("demo-jalur");
  const name = "Test jalur demo";
  const shot = (label: string) =>
    page.screenshot({ path: path.resolve("_ai/reports/screens/demo", label + ".png"), fullPage: true });
  const nav = () => page.getByRole("banner").getByRole("navigation", { name: "Utama" });
  const step = (text: string) => console.log("  demo:", text);

  const predict = async (p: Page, age: string, area: string) => {
    await p.locator("#age-0").fill(age);
    await p.locator("#area-0").fill(area);
    await p.getByRole("button", { name: "Hitung perkiraan" }).click();
    return p.getByRole("article").first();
  };
  const trainAndUse = async (version: number) => {
    await page.goto("/model?dataset=" + slug);
    await page.getByRole("button", { name: "Latih model" }).click();
    await expect(page.getByRole("heading", { name: new RegExp(`Versi ${version} .* baris data`) })).toBeVisible();
    await page.getByRole("button", { name: "Pakai versi ini" }).click();
    await expect(page.getByRole("region", { name: "Versi yang dipakai" })).toContainText(`Versi ${version}`);
  };

  try {
    await cleanupTestData(owner);

    // --- guest ---------------------------------------------------------------------------
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Berapa hasil kebun kelapamu?");
    await nav().getByRole("link", { name: "Metodologi" }).click();
    await expect(page).toHaveURL(/\/metodologi$/);
    await expect(page.getByText(/Alghifari/).first()).toBeVisible();
    await expect(page.getByRole("contentinfo").getByRole("link", { name: /Muhammadiyah Aceh|repository/i }))
      .toHaveAttribute("href", "https://repository.unmuha.ac.id/id/eprint/3340/");
    step("landing and methodology with source attribution");

    await nav().getByRole("link", { name: "Prediksi" }).click();
    await expect(page).toHaveURL(/\/prediksi$/);
    await expect(await predict(page, "20", "0,03")).toContainText("3.291,3");
    await expect(await predict(page, "18", "0,006")).toContainText("-216,4");
    await expect(page.getByRole("article").first()).toContainText("tidak mungkin secara fisik");
    await expect(page.getByRole("button", { name: "Simpan ke riwayat" })).toHaveCount(0);
    step("guest prediction 20/0.03 = 3,291.3 and 18/0.006 = -216.4 with warning, no save button");

    // --- admin: dataset, import, train, activate -----------------------------------------
    await page.getByRole("contentinfo").getByRole("link", { name: "Masuk admin" }).click();
    await page.getByLabel("Email").fill(requireEnv("TEST_ADMIN_EMAIL"));
    await page.getByLabel("Kata sandi").fill(requireEnv("TEST_ADMIN_PASSWORD"));
    await page.getByRole("button", { name: "Masuk", exact: true }).click();
    await expect(page.getByRole("banner").getByRole("button", { name: "Keluar" })).toBeVisible();
    step("admin login");

    await page.goto("/data");
    await page.getByText("Buat dataset pribadi baru").click();
    await page.getByLabel("Nama", { exact: true }).fill(name);
    await page.getByLabel("Slug (alamat singkat)").fill(slug);
    await page.getByLabel("Satuan produksi").fill(unit);
    await page.getByRole("button", { name: "Buat dataset privat" }).click();
    await expect(page.getByRole("heading", { level: 2, name })).toBeVisible();
    step("private dataset created");

    await page.locator("#import-file").setInputFiles({ name: "demo.csv", mimeType: "text/csv", buffer: Buffer.from(modelCsv, "utf8") });
    await page.getByRole("button", { name: "Pratinjau" }).click();
    await expect(page.getByTestId("import-report")).toContainText("26 baris, 26 valid, 0 tidak valid");
    await expect(page.getByText("Dataset ini masih kosong.")).toBeVisible();
    await page.getByRole("button", { name: "Simpan impor" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Tersimpan: 26 baris data" })).toBeVisible();
    step("CSV previewed (nothing written) and committed, 26 rows");

    await trainAndUse(1);
    step("version 1 trained, reviewed and activated");

    // --- predict and save ------------------------------------------------------------------
    await page.goto("/prediksi?dataset=" + slug);
    const first = await predict(page, "20", "0,03");
    await expect(first).toContainText("3.291,3");
    await page.getByRole("button", { name: "Simpan ke riwayat" }).click();
    await expect(page.getByText("Tersimpan.")).toBeVisible();
    await page.goto("/riwayat");
    const saved = page.getByRole("listitem").filter({ hasText: name }).filter({ hasText: "Model versi 1" });
    await expect(saved).toContainText("3.291,3");
    const savedText = await saved.innerText();
    const row = async () => (await owner`
      select p.* from app.predictions p join app.datasets d on d.id = p.dataset_id where d.slug = ${slug} order by p.created_at limit 1`)[0];
    const savedRow = await row();
    step("prediction saved and listed in history");

    // --- add data, stale, retrain, re-activate --------------------------------------------
    await page.goto("/data?dataset=" + slug);
    await page.getByText("Tambah baris data").click();
    await page.getByLabel("ID", { exact: true }).fill("test-tambahan");
    await page.getByLabel("Umur pohon (tahun)").fill("20");
    await page.getByLabel("Luas lahan", { exact: true }).fill("0.02");
    await page.getByLabel("Produksi", { exact: true }).fill("9000");
    await page.getByRole("button", { name: "Simpan baris" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Tersimpan." })).toBeVisible();

    await page.goto("/prediksi?dataset=" + slug);
    const stale = page.getByText("Data sudah berubah sejak model dilatih.");
    await expect(stale).toBeVisible();
    await shot("stale");
    step("row added; model marked stale");

    await trainAndUse(2);
    await page.goto("/prediksi?dataset=" + slug);
    await expect(stale).toHaveCount(0);
    const second = await predict(page, "20", "0,03");
    await expect(second).toContainText("kg/tahun");
    await expect(second).not.toContainText("3.291,3");
    step("version 2 trained and activated; the new estimate differs");

    await page.goto("/riwayat");
    await expect(saved).toBeVisible();
    expect(await saved.innerText()).toBe(savedText);
    expect(await row()).toEqual(savedRow);
    await shot("history");
    step("saved history is unchanged (page text and database row)");

    // --- logout and denied access ----------------------------------------------------------
    await page.getByRole("banner").getByRole("button", { name: "Keluar" }).click();
    await expect(page.getByRole("contentinfo").getByRole("link", { name: "Masuk admin" })).toBeVisible();
    await page.goto("/riwayat");
    await expect(page).toHaveURL(/\/masuk\?next=%2Friwayat/);
    for (const route of ["/model?dataset=", "/prediksi?dataset="]) {
      await page.goto(route + slug);
      await expect(page.getByRole("heading", { level: 1, name: "Halaman tidak ditemukan." })).toBeVisible();
    }
    await page.goto("/data?dataset=" + slug);
    await expect(page.getByRole("heading", { level: 2, name: /Aceh Barat Daya/ })).toBeVisible();
    await expect(page.getByText(name)).toHaveCount(0);
    for (const suffix of ["", "/observations", "/export?scope=all", "/model-runs"]) {
      expect((await page.request.get("/api/datasets/" + slug + suffix)).status(), suffix).toBe(404);
    }
    expect((await page.request.get("/api/predictions")).status()).toBe(401);
    step("after logout: history, private pages and private API are refused");
  } finally {
    try {
      await cleanupTestData(owner);
      expect(await countTestRows(owner)).toBe(0);
    } finally {
      await owner.end({ timeout: 5 });
    }
  }
});
