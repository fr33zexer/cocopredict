import { expect, test as base, type Page } from "@playwright/test";
import { requireEnv, testSlug } from "../integration/helpers/db";
import { modelCsv, unit } from "../integration/helpers/model-data";

/** Every spec fails on a Content-Security-Policy violation or an uncaught error in the browser. */
export const test = base.extend<{ browserProblems: string[] }>({
  browserProblems: [async ({ context }, use) => {
    const problems: string[] = [];
    context.on("console", (m) => {
      if (/content security policy/i.test(m.text())) problems.push(m.text());
    });
    context.on("weberror", (e) => problems.push(`${e.page()?.url() ?? "?"} ${e.error().message}`));
    await use(problems);
    expect(problems, "CSP violations and uncaught browser errors").toEqual([]);
  }, { auto: true }],
});
export { expect };

/** The page must never be wider than the screen. */
export async function expectNoSidewaysScroll(page: Page) {
  const { scroll, inner } = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, inner: window.innerWidth }));
  expect(scroll, `scrollWidth of ${page.url()}`).toBeLessThanOrEqual(inner);
}

export async function signIn(page: Page, next: string) {
  await page.goto("/masuk?next=" + encodeURIComponent(next));
  await page.getByLabel("Email").fill(requireEnv("TEST_ADMIN_EMAIL"));
  await page.getByLabel("Kata sandi").fill(requireEnv("TEST_ADMIN_PASSWORD"));
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(next.replace(/[?]/g, "\\?") + "$"));
}

/** A disposable private dataset with an active model. The page must already be signed in as admin. */
export async function createTrainedDataset(page: Page, origin: string, name: string, slugName: string) {
  const headers = { origin: new URL(origin).origin };
  const slug = testSlug(slugName);
  const created = await page.request.post("/api/datasets", { headers, data: { slug, name, productionUnit: unit } });
  expect(created.status()).toBe(201);
  const api = "/api/datasets/" + (await created.json()).dataset.id;
  expect((await page.request.post(api + "/import/commit?expectedRevision=1", {
    headers: { ...headers, "content-type": "text/csv" }, data: modelCsv,
  })).status()).toBe(201);
  const trained = await page.request.post(api + "/model-runs", { headers, data: { expectedRevision: 2 } });
  const { run } = await trained.json();
  expect((await page.request.post(api + "/model-runs/" + run.id + "/activate", { headers, data: { expectedRevision: 2 } })).status()).toBe(200);
  return { slug, api, headers };
}
