import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { cleanupTestData, countTestRows, ownerSql, requireEnv, testSlug } from "../integration/helpers/db";
import { modelCsv, unit } from "../integration/helpers/model-data";

async function shot(page: Page, name: string) {
  for (const [width, height] of [[1440, 900], [390, 844]] as const) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => document.fonts.ready);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.screenshot({ path: path.resolve("_ai/reports/screens", name + "-" + width + ".png"), fullPage: true });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}

async function fill(page: Page, index: number, age: string, area: string) {
  await page.locator("#age-" + index).fill(age);
  await page.locator("#area-" + index).fill(area);
}

test("guest predicts, admin predicts and saves, history lists it", async ({ page, baseURL }) => {
  const owner = await ownerSql();
  try {
    await cleanupTestData(owner);
    await page.goto("/app/predict");
    await fill(page, 0, "20", "0,03");
    await page.getByRole("button", { name: "Tambah skenario" }).click();
    await fill(page, 0, "20", "0,03");
    await fill(page, 1, "18", "0,006");
    await page.getByRole("button", { name: "Hitung perkiraan" }).click();
    await expect(page.getByRole("article").first()).toContainText("3.291,3");
    await expect(page.getByRole("article").nth(1)).toContainText("-216,4");
    await expect(page.getByRole("article").nth(1)).toContainText("tidak mungkin secara fisik");
    await expect(page.getByRole("table", { name: "Perbandingan skenario" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Simpan ke riwayat" })).toHaveCount(0);
    await shot(page, "predict");

    await fill(page, 0, "40", "0,03");
    await page.getByRole("button", { name: "Hitung perkiraan" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("umur 40");
    await expect(page.getByRole("article")).toHaveCount(0);
    await dialog.getByRole("button", { name: "Tetap hitung" }).click();
    await expect(page.getByRole("article").first()).toContainText("Di luar rentang data latih");

    await page.goto("/login?next=%2Fapp%2Fpredict");
    await page.getByLabel("Email").fill(requireEnv("TEST_ADMIN_EMAIL"));
    await page.getByLabel("Kata sandi").fill(requireEnv("TEST_ADMIN_PASSWORD"));
    await page.getByRole("button", { name: "Masuk" }).click();
    await expect(page).toHaveURL(/\/app\/predict$/);

    // Saved rows are immutable, so the admin saves against a disposable test- dataset.
    const slug = testSlug("predict-ui");
    const headers = { origin: new URL(baseURL!).origin };
    const created = await page.request.post("/api/datasets", { headers, data: { slug, name: "Test prediksi", productionUnit: unit } });
    expect(created.status()).toBe(201);
    const api = "/api/datasets/" + (await created.json()).dataset.id;
    expect((await page.request.post(api + "/import/commit?expectedRevision=1", {
      headers: { ...headers, "content-type": "text/csv" }, data: modelCsv,
    })).status()).toBe(201);
    const trained = await page.request.post(api + "/model-runs", { headers, data: { expectedRevision: 2 } });
    const { run } = await trained.json();
    expect((await page.request.post(api + "/model-runs/" + run.id + "/activate", { headers, data: { expectedRevision: 2 } })).status()).toBe(200);

    await page.goto("/app/predict?dataset=" + slug);
    await fill(page, 0, "18", "0,006");
    await page.getByRole("button", { name: "Hitung perkiraan" }).click();
    await page.getByRole("button", { name: "Simpan ke riwayat" }).click();
    await expect(page.getByText("Tersimpan.")).toBeVisible();
    await page.getByRole("link", { name: "Lihat riwayat" }).click();
    const item = page.getByRole("listitem").filter({ hasText: "Test prediksi" }).first();
    await expect(item).toContainText("-216,4");
    await expect(item).toContainText("WIB");
    await expect(item).toContainText("Model v1");
    await shot(page, "history");
  } finally {
    try {
      await cleanupTestData(owner);
      expect(await countTestRows(owner)).toBe(0);
    } finally {
      await owner.end({ timeout: 5 });
    }
  }
});
