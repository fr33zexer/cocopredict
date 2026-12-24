import path from "node:path";
import { test } from "@playwright/test";

const out = path.resolve(__dirname, "../../docs/agent/EXEC-02_screens");

// Only the two pages this phase changed, as a guest, on the real DEV data.
const shots: Array<{ name: string; url: string; width: number; height: number }> = [
  { name: "data-desktop", url: "/app/data", width: 1440, height: 900 },
  { name: "data-mobile", url: "/app/data", width: 390, height: 844 },
  { name: "methodology-desktop", url: "/app/methodology", width: 1440, height: 900 },
  { name: "methodology-mobile", url: "/app/methodology", width: 390, height: 844 },
];

for (const s of shots) {
  test(`screenshot ${s.name}`, async ({ page }) => {
    await page.setViewportSize({ width: s.width, height: s.height });
    await page.goto(s.url);
    await page.waitForLoadState("networkidle");
    await page.screenshot({ path: path.join(out, `${s.name}.png`), fullPage: true });
  });
}
