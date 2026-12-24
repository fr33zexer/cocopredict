import path from "node:path";
import { expect, test } from "@playwright/test";
import { cleanupTestData, countTestRows, ownerSql, requireEnv, testSlug } from "../integration/helpers/db";
import { modelCsv, unit } from "../integration/helpers/model-data";

test("guest reviews demo, admin trains and activates a private version", async ({ page, request, baseURL }) => {
  const owner = await ownerSql();
  try {
    await cleanupTestData(owner);
    await page.goto("/app/models");
    await expect(page.getByRole("heading", { name: "Studio Model", level: 1 })).toBeVisible();
    await expect(page.getByRole("heading", { name: /26 observasi/ })).toBeVisible();
    await expect(page.getByRole("row", { name: /Umur \+ luas/ })).toContainText("0,878");
    await expect(page.getByRole("row", { name: /Luas saja/ })).toContainText("0,8826");
    await expect(page.getByText("ACEH-024", { exact: true }).first()).toBeVisible();
    await expect(page.getByRole("button", { name: /^(Latih|Aktifkan)$/ })).toHaveCount(0);
    await expect(page.locator("main svg[role=img]")).toHaveCount(2);

    for (const [width, height] of [[1440, 900], [390, 844]] as const) {
      await page.setViewportSize({ width, height });
      await page.evaluate(() => document.fonts.ready);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      await page.screenshot({ path: path.resolve("docs/agent/EXEC-03_screens", "models-" + width + ".png"), fullPage: true });
    }

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/login?next=%2Fapp%2Fmodels");
    await page.getByLabel("Email").fill(requireEnv("TEST_ADMIN_EMAIL"));
    await page.getByLabel("Kata sandi").fill(requireEnv("TEST_ADMIN_PASSWORD"));
    await page.getByRole("button", { name: "Masuk" }).click();
    await expect(page.getByRole("button", { name: "Latih" })).toBeEnabled();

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

    await page.goto("/app/models?dataset=" + slug);
    await expect(page.getByRole("heading", { name: "Belum ada model" })).toBeVisible();
    await page.getByRole("button", { name: "Latih" }).click();
    await expect(page.getByRole("heading", { name: /Versi 1 .*26 observasi/ })).toBeVisible();
    await page.getByRole("button", { name: "Aktifkan" }).click();
    await expect(page.getByRole("link", { name: /v1 .*Aktif/ })).toBeVisible();
    await page.reload();
    await expect(page.getByText(/Versi aktif v1/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Aktifkan" })).toHaveCount(0);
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
