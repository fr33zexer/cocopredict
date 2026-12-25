import { expect, test, type Locator, type Page } from "@playwright/test";
import { expectNoSidewaysScroll, signIn } from "./helpers";

const PHONE = { width: 390, height: 844 };

async function expectFits(page: Page, route: string) {
  await page.goto(route);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await expectNoSidewaysScroll(page);
}

/** Moves focus with Tab only, so the target has to be reachable by keyboard. */
async function tabTo(page: Page, target: Locator) {
  await expect(target).toBeVisible();
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press("Tab");
    if (await target.evaluate(el => el === document.activeElement)) return;
  }
  await expect(target).toBeFocused();
}

test("every public route fits a 390 px screen", async ({ page }) => {
  await page.setViewportSize(PHONE);
  for (const route of ["/", "/prediksi", "/data", "/model", "/metodologi", "/masuk", "/tidak-ada"]) {
    await expectFits(page, route);
  }
});

test("every admin route fits a 390 px screen", async ({ page }) => {
  await page.setViewportSize(PHONE);
  await signIn(page, "/riwayat");
  for (const route of ["/riwayat", "/", "/prediksi", "/data", "/model", "/metodologi"]) {
    await expectFits(page, route);
  }
});

test("home prediction bar: a positive estimate, then a negative one with a warning", async ({ page }) => {
  await page.goto("/");
  const result = page.getByTestId("quick-result");
  const calculate = async (age: string, area: string) => {
    await page.getByLabel("Umur pohon (tahun)").fill(age);
    await page.getByLabel("Luas lahan (ha)").fill(area);
    await page.getByRole("button", { name: "Hitung perkiraan" }).click();
  };

  await calculate("20", "0,03");
  await expect(result).toContainText("3.291");
  await expect(result).not.toContainText("Hasil negatif");

  await calculate("18", "0,006");
  await expect(result).toContainText("-216");
  await expect(result).toContainText("Hasil negatif tidak mungkin secara fisik.");
});

test("keyboard only: from the home page to the prediction result", async ({ page }) => {
  await page.goto("/");
  await tabTo(page, page.getByLabel("Umur pohon (tahun)"));
  await page.keyboard.type("20");
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("Luas lahan (ha)")).toBeFocused();
  await page.keyboard.type("0,03");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Hitung perkiraan" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("quick-result")).toContainText("3.291");

  await tabTo(page, page.getByRole("link", { name: "Lihat rinciannya" }));
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/prediksi\?umur=20&luas=0%2C03$/);
  await tabTo(page, page.getByRole("button", { name: "Hitung perkiraan" }));
  await page.keyboard.press("Enter");
  await expect(page.getByRole("article")).toContainText("3.291,3");
});
