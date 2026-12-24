import path from "node:path";
import { test } from "@playwright/test";

const out = path.resolve(__dirname, "../../docs/agent/EXEC-01_screens");

const shots: Array<{ name: string; url: string; width: number; height: number; full?: boolean }> = [
  { name: "landing-desktop", url: "/", width: 1440, height: 900, full: true },
  { name: "workspace-overview-desktop", url: "/app", width: 1440, height: 900 },
  { name: "predict-empty-desktop", url: "/app/predict", width: 1440, height: 900 },
  { name: "workspace-overview-mobile", url: "/app", width: 390, height: 844 },
  { name: "login-desktop", url: "/login", width: 1440, height: 900 },
];

for (const s of shots) {
  test(`screenshot ${s.name}`, async ({ page }) => {
    await page.setViewportSize({ width: s.width, height: s.height });
    await page.goto(s.url);
    await page.waitForLoadState("networkidle");
    await page.screenshot({ path: path.join(out, `${s.name}.png`), fullPage: s.full ?? false });
  });
}