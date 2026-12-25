import { type Page } from "@playwright/test";
import { expect, test } from "./helpers";

const email = process.env.TEST_ADMIN_EMAIL;
const password = process.env.TEST_ADMIN_PASSWORD;

// Desktop viewport: the top navbar. (The mobile menu is a second, hidden copy in the DOM.)
const bar = (page: Page) => page.getByRole("banner");
const nav = (page: Page) => bar(page).getByRole("navigation", { name: "Utama" });
const footer = (page: Page) => page.getByRole("contentinfo");

async function login(page: Page, pw = password!, next?: string) {
  await page.goto(next ? `/masuk?next=${encodeURIComponent(next)}` : "/masuk");
  await page.getByLabel("Email").fill(email!);
  await page.getByLabel("Kata sandi").fill(pw);
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
}

test.describe("guest", () => {
  test("opens the home page and the site without an account, with no admin controls", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Berapa hasil kebun kelapamu?");
    await expect(nav(page).getByRole("link", { name: "Riwayat" })).toHaveCount(0);
    await expect(nav(page).getByRole("link", { name: "Prediksi" })).toBeVisible();
    await expect(bar(page).getByRole("button", { name: "Keluar" })).toHaveCount(0);
    await expect(bar(page).getByRole("link", { name: "Masuk admin" })).toHaveCount(0);
    await expect(footer(page).getByRole("link", { name: "Masuk admin" })).toBeVisible();
    await expect(page.getByText(/workspace/i)).toHaveCount(0);
  });

  test("admin-only page sends a guest to the login page", async ({ page }) => {
    await page.goto("/riwayat");
    await expect(page).toHaveURL(/\/masuk\?next=%2Friwayat/);
    await expect(page.getByRole("heading", { name: "Masuk admin" })).toBeVisible();
  });

  test("there is no sign-up link or form on the login page", async ({ page }) => {
    await page.goto("/masuk");
    const signup = /^(daftar|sign.?up|register|buat akun)/i;
    await expect(page.getByRole("link", { name: signup })).toHaveCount(0);
    await expect(page.getByRole("button", { name: signup })).toHaveCount(0);
    const names = await page.locator("main form input").evaluateAll((els) => els.map((e) => (e as HTMLInputElement).name).filter((n) => !n.startsWith("$ACTION")).sort());
    expect(names).toEqual(["email", "next", "password"]); // no name, confirm-password or other sign-up fields
  });
});

test.describe("admin login and logout (real DEV Supabase Auth)", () => {
  test.skip(!email || !password, "TEST_ADMIN_EMAIL / TEST_ADMIN_PASSWORD are not set in .env.local");

  test("wrong password is refused and the session stays closed", async ({ page }) => {
    await login(page, "definitely-not-the-password");
    await expect(page.getByRole("alert").filter({ hasText: "Email atau kata sandi salah." })).toBeVisible();
    await expect(page).toHaveURL(/\/masuk/);
    await page.goto("/riwayat");
    await expect(page).toHaveURL(/\/masuk/);
  });

  test("login -> admin area -> reload keeps the session -> logout closes it", async ({ page }) => {
    await login(page, password!, "/riwayat");
    await expect(page).toHaveURL(/\/riwayat$/);
    await expect(page.getByRole("heading", { level: 1, name: "Riwayat" })).toBeVisible();
    await expect(bar(page).getByText("Admin", { exact: true }).filter({ visible: true })).toHaveCount(1);
    await expect(nav(page).getByRole("link", { name: "Riwayat" })).toBeVisible();
    await expect(footer(page).getByRole("link", { name: "Masuk admin" })).toHaveCount(0);

    await page.reload();
    await expect(page.getByRole("heading", { level: 1, name: "Riwayat" })).toBeVisible();

    await bar(page).getByRole("button", { name: "Keluar" }).click();
    await expect(page).toHaveURL(/\/$/);

    await page.goto("/riwayat");
    await expect(page).toHaveURL(/\/masuk/);
    await page.goto("/");
    await expect(footer(page).getByRole("link", { name: "Masuk admin" })).toBeVisible();
    await expect(nav(page).getByRole("link", { name: "Riwayat" })).toHaveCount(0);
  });

  test("an already logged-in admin visiting /masuk is sent on", async ({ page }) => {
    await login(page);
    await expect(page).toHaveURL(/localhost:3100\/$/);
    await expect(bar(page).getByRole("button", { name: "Keluar" })).toBeVisible();
    await page.goto("/masuk");
    await expect(page).toHaveURL(/localhost:3100\/$/);
    await bar(page).getByRole("button", { name: "Keluar" }).click();
    await expect(footer(page).getByRole("link", { name: "Masuk admin" })).toBeVisible();
  });

  test("login redirect target cannot leave the site", async ({ page }) => {
    await login(page, password!, "//evil.example/steal");
    await expect(bar(page).getByRole("button", { name: "Keluar" })).toBeVisible();
    await expect(page).toHaveURL(/localhost:3100\/$/);
    await bar(page).getByRole("button", { name: "Keluar" }).click();
    await expect(footer(page).getByRole("link", { name: "Masuk admin" })).toBeVisible();
  });
});
