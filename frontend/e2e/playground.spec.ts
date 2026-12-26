import { expect, test } from "@playwright/test";

const SHOT_DIR =
  "/Users/marttiylikoski/.gemini/antigravity/brain/c1353315-5f24-4157-8463-52e11fc4d2eb/scratch";

test.describe("Live / Playground Mode Isolation & Demand Lead Workflow", () => {
  test("Live starts empty, Playground shows Nairobi sample data, resets cleanly, and isolates /scout", async ({
    browser,
  }) => {
    const context = await browser.newContext({
      colorScheme: "light",
      viewport: { width: 1440, height: 900 },
    });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));

    // 1. Open app & sign in as Admin
    await page.goto("/", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: /Wanjiku Mwangi/i }).click();
    await expect(page.getByRole("navigation", { name: "Main navigation" })).toBeVisible();

    // 2. Live mode is active by default and starts clean (0 objects + Quick-Start card)
    const modeGroup = page.getByRole("group", { name: "Workspace mode" });
    await expect(modeGroup.getByRole("button", { name: "Live" })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    await expect(page.getByText(/0 objs/i)).toBeVisible();
    await expect(page.getByText(/Your live rollout map is clean and ready/i)).toBeVisible();
    await page.waitForTimeout(800);
    await page.screenshot({ path: `${SHOT_DIR}/live-empty-map.png` });

    // Check Search Rings page in Live mode is empty
    await page.getByRole("link", { name: "Search Rings" }).click();
    await expect(page.getByText(/No Search Rings in Live workspace yet/i)).toBeVisible();

    // 3. Switch to Playground Mode -> violet banner + full Nairobi sample data appears
    await modeGroup.getByRole("button", { name: "Playground" }).click();
    await expect(page.getByRole("status", { name: "Playground mode active" })).toBeVisible();
    await expect(page.getByText("Kasarani Mwiki Junction Ring")).toBeVisible();
    await expect(page.getByText("Kawangware Stage 56 Ring")).toBeVisible();
    await expect(page.getByText("Geospatial Demand Leads (3)")).toBeVisible();
    await page.screenshot({ path: `${SHOT_DIR}/playground-rings.png` });

    // Check Map View in Playground shows 10 sample objects + banner
    await page.getByRole("link", { name: "Map View" }).click();
    await expect(page.getByText(/10 objs/i)).toBeVisible();
    await page.waitForTimeout(900);
    await page.screenshot({ path: `${SHOT_DIR}/playground-map.png` });

    // 4. Log a Demand Lead in Playground via the new UI drawer
    await page.getByRole("button", { name: "Log Demand Lead" }).click();
    await expect(page.getByRole("complementary", { name: "Log geospatial demand lead" })).toBeVisible();
    // Click map center to pick coordinate
    const mapBox = await page.locator("canvas.maplibregl-canvas").boundingBox();
    expect(mapBox).not.toBeNull();
    await page.mouse.click(mapBox!.x + mapBox!.width * 0.45, mapBox!.y + mapBox!.height * 0.5);
    await page.getByLabel("Demand Cluster Title *").fill("Playwright Test Stage 45");
    await page.getByLabel("Estimated Daily Riders").fill("310");
    await page.getByRole("button", { name: "Save Demand Lead" }).click();
    await expect(page.getByText("Logged Demand Lead")).toBeVisible();
    await expect(page.getByText(/11 objs/i)).toBeVisible();

    // 5. Switch back to Live -> verify test lead did NOT leak into Live!
    await modeGroup.getByRole("button", { name: "Live" }).click();
    await expect(page.getByRole("status", { name: "Playground mode active" })).toHaveCount(0);
    await expect(page.getByText(/0 objs/i)).toBeVisible();

    // 6. Switch back to Playground & click Reset Sample Data -> restores 10 objs
    await modeGroup.getByRole("button", { name: "Playground" }).click();
    await expect(page.getByText(/11 objs/i)).toBeVisible();
    await page.getByRole("button", { name: "Reset Sample Data" }).click();
    await expect(page.getByText(/10 objs/i)).toBeVisible();

    // 7. Verify /scout PWA shows Playground mode banner & mode toggle
    await page.setViewportSize({ width: 412, height: 915 });
    await page.goto("/scout", { waitUntil: "networkidle" });
    await expect(page.getByRole("status", { name: "Scout Playground mode active" })).toBeVisible();
    await page.screenshot({ path: `${SHOT_DIR}/scout-playground.png` });

    // Leave browser back on Live mode
    await page.getByRole("group", { name: "Scout workspace mode" }).getByRole("button", { name: "Live" }).click();
    await expect(page.getByRole("status", { name: "Scout Playground mode active" })).toHaveCount(0);

    expect(errors).toEqual([]);
    await context.close();
  });
});
