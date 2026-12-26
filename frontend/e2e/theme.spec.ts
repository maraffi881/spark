import { expect, test } from "@playwright/test";

const SHOT_DIR =
  "/Users/marttiylikoski/.gemini/antigravity/brain/10ad93fc-7d19-4b23-945c-a11e9dde8d1e/scratch";

test.describe("Light Nordic + Dark Slate + Auto Theme", () => {
  test("Auto mode tracks device prefers-color-scheme and manual override persists", async ({
    browser,
  }) => {
    // 1. Emulate device Light preference
    const lightCtx = await browser.newContext({
      colorScheme: "light",
      viewport: { width: 1440, height: 900 },
    });
    const page = await lightCtx.newPage();
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));

    await page.goto("/", { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { name: /Site Planner/i })).toBeVisible();

    // Auto resolves to Light Nordic
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    const lightBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(lightBg).toBe("rgb(244, 246, 249)"); // #f4f6f9

    await page.screenshot({ path: `${SHOT_DIR}/login-light.png` });

    // Switch manually to Dark on login screen
    await page.getByRole("radio", { name: "Dark theme" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    const darkBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(darkBg).toBe("rgb(9, 13, 22)"); // #090d16
    await page.screenshot({ path: `${SHOT_DIR}/login-dark.png` });

    // Reload -> dark override persists
    await page.reload({ waitUntil: "networkidle" });
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");

    // Switch back to Auto -> returns to Light (matching emulated OS light)
    await page.getByRole("radio", { name: "Auto theme" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");

    // Sign in via quick login (ADMIN)
    await page.getByRole("button", { name: /Wanjiku Mwangi/i }).click();
    await expect(page.getByRole("navigation", { name: "Main navigation" })).toBeVisible();

    // Map View screenshot in Light Nordic
    await page.waitForTimeout(1200);
    await page.screenshot({ path: `${SHOT_DIR}/map-light.png` });

    // Candidates Pipeline in Light Nordic
    await page.getByRole("link", { name: "Candidates Pipeline" }).click();
    await expect(page.getByRole("heading", { name: /Active Candidates Pipeline/i })).toBeVisible();
    await expect(page.getByRole("link", { name: /Workspace/i }).first()).toBeVisible();
    await page.screenshot({ path: `${SHOT_DIR}/candidates-light.png` });

    // Open first candidate workspace in Light Nordic
    await page.getByRole("link", { name: /Workspace/i }).first().click();
    await expect(page.getByRole("tablist", { name: /Candidate workspace sections/i })).toBeVisible();
    await page.screenshot({ path: `${SHOT_DIR}/workspace-light.png` });

    // Investor Summary in Light Nordic
    await page.getByRole("link", { name: "Investor Summary" }).click();
    await expect(
      page.getByRole("heading", { name: /Nairobi Rollout Pipeline Summary/i })
    ).toBeVisible();
    await page.screenshot({ path: `${SHOT_DIR}/investor-light.png` });

    // Toggle Dark theme from header while authenticated
    await page.getByRole("radio", { name: "Dark theme" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await page.getByRole("link", { name: "Map View" }).click();
    await page.waitForTimeout(800);
    await page.screenshot({ path: `${SHOT_DIR}/map-dark.png` });

    // Switch back to Light and check /scout PWA on mobile viewport
    await page.getByRole("radio", { name: "Light theme" }).click();
    await page.setViewportSize({ width: 412, height: 915 });
    await page.goto("/scout", { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { name: /VoltBay Scout/i })).toBeVisible();
    await page.screenshot({ path: `${SHOT_DIR}/scout-light.png` });

    expect(errors).toEqual([]);
    await lightCtx.close();

    // 2. Emulate device Dark preference with fresh storage -> Auto resolves to Dark
    const darkCtx = await browser.newContext({
      colorScheme: "dark",
      viewport: { width: 1440, height: 900 },
    });
    const darkPage = await darkCtx.newPage();
    await darkPage.goto("/", { waitUntil: "networkidle" });
    await expect(darkPage.locator("html")).toHaveAttribute("data-theme", "dark");
    await darkCtx.close();
  });
});
