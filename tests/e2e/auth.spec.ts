import { expect, test, type Page } from "@playwright/test";

const email = process.env.TEST_ADMIN_EMAIL;
const password = process.env.TEST_ADMIN_PASSWORD;

// Desktop viewport: the visible rail. (The mobile menu is a second, hidden copy in the DOM.)
const rail = (page: Page) => page.getByRole("complementary");
const railNav = (page: Page) => rail(page).getByRole("navigation", { name: "Navigasi workspace" });

async function login(page: Page, pw = password!, next?: string) {
  await page.goto(next ? `/login?next=${encodeURIComponent(next)}` : "/login");
  await page.getByLabel("Email").fill(email!);
  await page.getByLabel("Kata sandi").fill(pw);
  await page.getByRole("button", { name: "Masuk" }).click();
}

test.describe("guest", () => {
  test("opens landing and workspace without an account, with no admin controls", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("perkiraan produksi kelapa");
    await page.goto("/app");
    await expect(rail(page).getByText("Mode pengunjung")).toBeVisible();
    await expect(railNav(page).getByRole("link", { name: "Riwayat" })).toHaveCount(0);
    await expect(railNav(page).getByRole("link", { name: "Prediksi" })).toBeVisible();
    await expect(rail(page).getByRole("link", { name: "Masuk admin" })).toBeVisible();
  });

  test("admin-only page sends a guest to the login page", async ({ page }) => {
    await page.goto("/app/history");
    await expect(page).toHaveURL(/\/login\?next=%2Fapp%2Fhistory/);
    await expect(page.getByRole("heading", { name: "Masuk admin" })).toBeVisible();
  });

  test("there is no sign-up link or form on the login page", async ({ page }) => {
    await page.goto("/login");
    const signup = /^(daftar|sign.?up|register|buat akun)/i;
    await expect(page.getByRole("link", { name: signup })).toHaveCount(0);
    await expect(page.getByRole("button", { name: signup })).toHaveCount(0);
    const names = await page.locator("form input").evaluateAll((els) => els.map((e) => (e as HTMLInputElement).name).filter((n) => !n.startsWith("$ACTION")).sort());
    expect(names).toEqual(["email", "next", "password"]); // no name, confirm-password or other sign-up fields
  });
});

test.describe("admin login and logout (real DEV Supabase Auth)", () => {
  test.skip(!email || !password, "TEST_ADMIN_EMAIL / TEST_ADMIN_PASSWORD are not set in .env.local");

  test("wrong password is refused and the session stays closed", async ({ page }) => {
    await login(page, "definitely-not-the-password");
    await expect(page.getByRole("alert").filter({ hasText: "Email atau kata sandi salah." })).toBeVisible();
    await expect(page).toHaveURL(/\/login/);
    await page.goto("/app/history");
    await expect(page).toHaveURL(/\/login/);
  });

  test("login -> admin area -> reload keeps the session -> logout closes it", async ({ page }) => {
    await login(page, password!, "/app/history");
    await expect(page).toHaveURL(/\/app\/history$/);
    await expect(page.getByRole("heading", { level: 1, name: "Riwayat" })).toBeVisible();
    await expect(rail(page).getByText("Admin", { exact: true })).toBeVisible();
    await expect(railNav(page).getByRole("link", { name: "Riwayat" })).toBeVisible();

    await page.reload();
    await expect(page.getByRole("heading", { level: 1, name: "Riwayat" })).toBeVisible();

    await rail(page).getByRole("button", { name: "Keluar" }).click();
    await expect(page).toHaveURL(/\/$/);

    await page.goto("/app/history");
    await expect(page).toHaveURL(/\/login/);
    await page.goto("/app");
    await expect(rail(page).getByText("Mode pengunjung")).toBeVisible();
    await expect(railNav(page).getByRole("link", { name: "Riwayat" })).toHaveCount(0);
  });

  test("an already logged-in admin visiting /login is sent on", async ({ page }) => {
    await login(page);
    await expect(page).toHaveURL(/\/app$/);
    await page.goto("/login");
    await expect(page).toHaveURL(/\/app$/);
    await rail(page).getByRole("button", { name: "Keluar" }).click();
    await expect(page).toHaveURL(/\/$/);
  });

  test("login redirect target cannot leave the site", async ({ page }) => {
    await login(page, password!, "//evil.example/steal");
    await expect(page).toHaveURL(/localhost:3100\/app$/);
    await rail(page).getByRole("button", { name: "Keluar" }).click();
    await expect(page).toHaveURL(/\/$/);
  });
});
