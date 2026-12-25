import path from "node:path";
import { type Locator, type Page } from "@playwright/test";
import { cleanupTestData, countTestRows, ownerSql } from "../integration/helpers/db";
import { expect, test, createTrainedDataset, expectNoSidewaysScroll, signIn } from "./helpers";

// Run with: SCREENSHOTS=1 npx playwright test screenshots
const out = path.resolve(__dirname, "../../_ai/reports/screens/halaman");
const SIZES = [[1440, 900], [768, 1024], [390, 844]] as const;

/** Loads lazy images by scrolling through, then returns to the top. */
async function settle(page: Page) {
  await page.evaluate(async () => {
    for (let y = 0; y < document.body.scrollHeight; y += window.innerHeight / 2) {
      window.scrollTo({ top: y, behavior: "instant" });
      await new Promise(done => setTimeout(done, 60));
    }
    window.scrollTo({ top: 0, behavior: "instant" });
    await document.fonts.ready;
  });
  await page.waitForFunction(() => [...document.images].every(img => img.complete && img.naturalWidth > 0));
  await page.waitForTimeout(250);
}

async function full(page: Page, name: string) {
  await settle(page);
  await expectNoSidewaysScroll(page);
  await page.screenshot({ path: path.join(out, name + ".png"), fullPage: true });
}

/** A crop of the full page, so the fixed navbar never covers the section. */
async function section(page: Page, target: Locator, name: string) {
  await settle(page);
  await expectNoSidewaysScroll(page);
  const clip = await target.evaluate(el => {
    const box = el.getBoundingClientRect();
    return { x: 0, y: box.top + window.scrollY, width: window.innerWidth, height: box.height };
  });
  await page.screenshot({ path: path.join(out, name + ".png"), fullPage: true, clip });
}

test.use({ contextOptions: { reducedMotion: "reduce" } });

for (const [width, height] of SIZES) {
  test(`public pages at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height });

    await page.goto("/");
    await settle(page);
    await page.screenshot({ path: path.join(out, `beranda-hero-${width}.png`) });
    await page.getByLabel("Umur pohon (tahun)").fill("20");
    await page.getByLabel("Luas lahan (ha)").fill("0,03");
    await page.getByRole("button", { name: "Hitung perkiraan" }).click();
    await expect(page.getByTestId("quick-result")).toContainText("3.291");
    await section(page, page.locator("#hitung"), `beranda-hitung-${width}`);
    await page.getByText("Seberapa akurat?").click();
    await section(page, page.locator("section[aria-labelledby=tanya]"), `beranda-faq-${width}`);
    await full(page, `beranda-penuh-${width}`);

    await page.goto("/prediksi?umur=20&luas=0,03");
    await page.getByRole("button", { name: "Hitung perkiraan" }).click();
    await expect(page.getByRole("article")).toContainText("3.291,3");
    await full(page, `prediksi-${width}`);
    await page.getByLabel("Umur pohon (tahun)").fill("18");
    await page.getByLabel("Luas lahan (ha)").fill("0,006");
    await page.getByRole("button", { name: "Hitung perkiraan" }).click();
    await expect(page.getByRole("article")).toContainText("-216,4");
    await full(page, `prediksi-negatif-${width}`);

    for (const [route, name] of [["/data", "data"], ["/model", "model"], ["/metodologi", "metodologi"], ["/masuk", "masuk"]] as const) {
      await page.goto(route);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await full(page, `${name}-${width}`);
    }
  });
}

async function openDisclosures(page: Page) {
  await page.locator("main details").evaluateAll(list => list.forEach(el => { (el as HTMLDetailsElement).open = true; }));
}

test("opened details, menu and dialog on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const [route, name] of [["/data", "data"], ["/model", "model"], ["/metodologi", "metodologi"]] as const) {
    await page.goto(route);
    await openDisclosures(page);
    await full(page, `${name}-detail-390`);
  }
  await page.goto("/");
  await page.getByRole("button", { name: "Buka menu" }).click();
  await page.waitForTimeout(500); // the header colour fades in
  await page.screenshot({ path: path.join(out, "menu-390.png") });
  await page.goto("/prediksi?umur=40&luas=0,03");
  await page.getByRole("button", { name: "Hitung perkiraan" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.screenshot({ path: path.join(out, "dialog-ekstrapolasi-390.png") });
  await page.goto("/tidak-ada");
  await full(page, "404-390");
});

test("admin history at every width", async ({ page, baseURL }) => {
  const owner = await ownerSql();
  try {
    await cleanupTestData(owner);
    await signIn(page, "/riwayat");
    const { api, headers } = await createTrainedDataset(page, baseURL!, "test- Kebun contoh", "shots");
    const ctx = await (await page.request.get(api + "/model-runs")).json();
    const saved = await page.request.post("/api/predictions", {
      headers,
      data: {
        datasetId: ctx.dataset.id, modelRunId: ctx.selected.id, expectedRevision: 2, confirmExtrapolation: true,
        scenarios: [{ treeAgeYears: 20, areaHa: 0.03 }, { treeAgeYears: 18, areaHa: 0.006 }, { treeAgeYears: 40, areaHa: 0.05 }],
      },
    });
    expect(saved.status()).toBe(201);
    for (const [width, height] of SIZES) {
      await page.setViewportSize({ width, height });
      await page.goto("/riwayat");
      await expect(page.getByRole("listitem").filter({ hasText: "test- Kebun contoh" }).first()).toBeVisible();
      await full(page, `riwayat-${width}`);
    }
    // Admin controls on a phone (still 390 wide here).
    const { slug } = ctx.dataset;
    await page.goto("/data?dataset=" + slug);
    await openDisclosures(page);
    await full(page, "data-admin-390");
    await page.goto("/model?dataset=" + slug);
    await openDisclosures(page);
    await full(page, "model-admin-390");
    await page.getByRole("button", { name: "Latih model" }).click();
    await expect(page.getByRole("dialog")).toContainText("Model untuk data ini sudah ada (v1).");
    await page.screenshot({ path: path.join(out, "dialog-latih-390.png") });
  } finally {
    try {
      await cleanupTestData(owner);
      expect(await countTestRows(owner)).toBe(0);
    } finally {
      await owner.end({ timeout: 5 });
    }
  }
});
