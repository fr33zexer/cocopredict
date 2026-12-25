import path from "node:path";
import { expect, test } from "@playwright/test";
import { cleanupTestData, countTestRows, ownerSql, testSlug } from "../integration/helpers/db";
import { modelCsv, unit } from "../integration/helpers/model-data";
import { expectNoSidewaysScroll, signIn } from "./helpers";

test("guest reviews demo, admin trains and activates a private version", async ({ page, request, baseURL }) => {
  const owner = await ownerSql();
  try {
    await cleanupTestData(owner);
    await page.goto("/model");
    await expect(page.getByRole("heading", { name: "Model perkiraan.", level: 1 })).toBeVisible();
    await expect(page.getByRole("heading", { name: /26 baris data/ })).toBeVisible();
    await expect(page.getByText("Rata-rata perkiraan meleset sekitar 877 kg/tahun.")).toBeVisible();
    await expect(page.getByText("Setiap pelatihan menyimpan versi baru, dan hanya satu versi yang dipakai.")).toBeVisible();
    await expect(page.getByRole("region", { name: "Versi yang dipakai" })).toContainText("Dipakai");
    // statistics stay behind "Detail teknis" until asked for
    const validation = page.getByRole("region", { name: "Validasi silang" });
    await expect(validation).toBeHidden();
    await page.locator("summary", { hasText: "Detail teknis" }).click();
    await expect(validation.getByRole("row", { name: /Umur \+ luas/ })).toContainText("0,878");
    await expect(validation.getByRole("row", { name: /Luas saja/ })).toContainText("0,8826");
    await expect(page.getByText("ACEH-024", { exact: true }).first()).toBeVisible();
    await expect(page.getByRole("button", { name: /^(Latih model|Pakai versi ini)$/ })).toHaveCount(0);
    await expect(page.locator("main svg[role=img]")).toHaveCount(2);

    for (const [width, height] of [[1440, 900], [390, 844]] as const) {
      await page.setViewportSize({ width, height });
      await page.evaluate(() => document.fonts.ready);
      await expectNoSidewaysScroll(page);
      await page.screenshot({ path: path.resolve("_ai/reports/screens", "models-" + width + ".png"), fullPage: true });
    }

    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(page, "/model");
    await expect(page.getByRole("button", { name: "Latih model" })).toBeEnabled();

    const slug = testSlug("studio");
    const headers = { origin: new URL(baseURL!).origin };
    const created = await page.request.post("/api/datasets", {
      headers, data: { slug, name: "Test studio", productionUnit: unit },
    });
    expect(created.status()).toBe(201);
    const { dataset } = await created.json();
    const api = "/api/datasets/" + dataset.id;
    const imported = await page.request.post(api + "/import/commit?expectedRevision=1", {
      headers: { ...headers, "content-type": "text/csv" }, data: modelCsv,
    });
    expect(imported.status()).toBe(201);
    const runCount = async () => (await (await page.request.get(api + "/model-runs")).json()).runs.length;

    await page.goto("/model?dataset=" + slug);
    await expect(page.getByRole("heading", { name: "Belum ada model" })).toBeVisible();
    await page.getByRole("button", { name: "Latih model" }).click();
    await expect(page.getByRole("heading", { name: /Versi 1 .*26 baris data/ })).toBeVisible();
    await page.getByRole("button", { name: "Pakai versi ini" }).click();
    const inUse = page.getByRole("region", { name: "Versi yang dipakai" });
    await expect(inUse.getByRole("link", { name: /Versi 1.*Dipakai/ })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("list", { name: "Status" })).toContainText("Versi 1 dipakai");
    await expect(page.getByRole("button", { name: "Pakai versi ini" })).toHaveCount(0);

    // Same data again: ask first, train only after an explicit yes.
    const dialog = page.getByRole("dialog");
    await page.getByRole("button", { name: "Latih model" }).click();
    await expect(dialog).toContainText("Model untuk data ini sudah ada (v1).");
    await dialog.getByRole("button", { name: "Batal" }).click();
    await expect(dialog).toBeHidden();
    expect(await runCount()).toBe(1);
    await page.getByRole("button", { name: "Latih model" }).click();
    await dialog.getByRole("button", { name: "Tetap latih" }).click();
    await expect(page.getByRole("heading", { name: /Versi 2 .*26 baris data/ })).toBeVisible();
    expect(await runCount()).toBe(2);
    await expect(page.getByRole("region", { name: "Versi baru, belum dipakai" })).toContainText("Versi 2");
    await page.getByRole("button", { name: "Pakai versi ini" }).click();
    await expect(inUse).toContainText("Versi 2");
    await expect(page.getByRole("region", { name: "Versi sebelumnya" })).toContainText("Versi 1");

    expect((await request.get(api + "/model-runs")).status()).toBe(404);
  } finally {
    try {
      await cleanupTestData(owner);
      expect(await countTestRows(owner)).toBe(0);
    } finally {
      await owner.end({ timeout: 5 });
    }
  }
});
