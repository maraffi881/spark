import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

// 1x1 transparent PNG to keep external raster map tile requests fast & deterministic in headless tests
const BLANK_TILE_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64"
);

async function stubExternalMapTiles(page: Page) {
  await page.route(/tile\.openstreetmap\.org|arcgisonline\.com/, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "image/png",
      body: BLANK_TILE_PNG,
    });
  });
}

async function loginAsAdmin(page: Page) {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /Site Planner/i })).toBeVisible();
  await expect(page.getByText("Dev Role Quick-Login (jwt_dev)")).toBeVisible();
  await page.getByRole("button", { name: /Wanjiku Mwangi/i }).click();
  await expect(page.getByRole("navigation", { name: "Main navigation" })).toBeVisible();
}

test.describe("VoltBay Site Planner — Phase 3 Desktop Web App E2E", () => {
  test("Full Admin walkthrough: GIS Map, Inspector, Search Rings, Comparator, Candidate Workspace & Graveyard", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    const failedApiCalls: string[] = [];

    page.on("pageerror", (err) => pageErrors.push(err.message));
    page.on("response", (res) => {
      if (res.url().includes("127.0.0.1:8000") && res.status() >= 400) {
        failedApiCalls.push(`${res.status()} ${res.request().method()} ${res.url()}`);
      }
    });

    await stubExternalMapTiles(page);

    // 1. Login as ADMIN via Dev Role Quick-Login
    await loginAsAdmin(page);

    // 2. Map View — verify canvas, layer toggles, basemap toggle, Drop Pin & Create Ring modes, Inspector
    await expect(page.locator("canvas.maplibregl-canvas")).toBeVisible();
    await expect(page.getByText("GIS Layers")).toBeVisible();
    await expect(page.getByText("10 objs")).toBeVisible();

    // Basemap toggle OSM <-> Satellite
    await page.getByRole("button", { name: "Satellite" }).click();
    await page.getByRole("button", { name: "OSM" }).click();

    // Drop New Pin mode
    await page.getByRole("button", { name: "Drop New Pin" }).click();
    await expect(page.getByText("Drop New Candidate Pin")).toBeVisible();
    await expect(page.getByText("Click anywhere on the map to drop pin")).toBeVisible();
    const mapCanvas = page.locator("canvas.maplibregl-canvas");
    const box = await mapCanvas.boundingBox();
    expect(box).not.toBeNull();
    await page.mouse.click(box!.x + box!.width * 0.45, box!.y + box!.height * 0.45);
    await expect(page.getByText(/Map Coordinate Locked/i)).toBeVisible();
    await page.getByRole("button", { name: "Cancel Pin Drop" }).click();

    // Create Ring mode
    await page.getByRole("button", { name: "Create Ring" }).click();
    await expect(page.getByText("Create New Search Ring")).toBeVisible();
    await page.mouse.click(box!.x + box!.width * 0.45, box!.y + box!.height * 0.45);
    await expect(page.getByText(/Map Coordinate Locked/i)).toBeVisible();
    await expect(page.getByText(/Cannibalization/i).first()).toBeVisible();
    await page.getByRole("button", { name: "Cancel Ring" }).click();

    // Click KE-NBO-R001 Search Ring marker to open slide-over inspector
    await page.getByRole("button", { name: /Search Ring KE-NBO-R001/i }).click();
    const inspector = page.getByLabel("Map feature inspector");
    await expect(inspector).toBeVisible();
    await expect(inspector.getByText("Kasarani Mwiki Junction Ring")).toBeVisible();
    await expect(inspector.getByText(/Buffer Clear|Cannibalization Overlap/i)).toBeVisible();
    await expect(inspector.getByText("KE-NBO-R001-A")).toBeVisible();
    await inspector.getByRole("button", { name: "Close inspector" }).click();

    // Toggle Candidate Pins off to verify layer toggle works and cleanly isolate the Graveyard pin
    const candidateLayerCheckbox = page.getByRole("checkbox", { name: /Candidate Pins/i });
    await candidateLayerCheckbox.uncheck();
    await expect(page.getByRole("button", { name: /Candidate KE-NBO-R001-A/i })).toHaveCount(0);

    // Click Graveyard marker to verify Graveyard inspector & rejection details
    await page.getByRole("button", { name: /Graveyard Lot KE-NBO-R001-D/i }).click();
    await expect(inspector).toBeVisible();
    await expect(inspector.getByText("Ngumba Drainage Basin Lot")).toBeVisible();
    await expect(inspector.getByText("SEVERE_FLOOD_RISK")).toBeVisible();
    await expect(inspector.getByText("ROAD_RESERVE")).toBeVisible();
    await expect(inspector.getByRole("button", { name: "Reopen from Graveyard" })).toBeVisible();
    await inspector.getByRole("button", { name: "Close inspector" }).click();
    await candidateLayerCheckbox.check();
    await expect(page.getByRole("button", { name: /Candidate KE-NBO-R001-A/i })).toBeVisible();

    // 3. Search Rings Page & Side-by-Side Ring Comparator
    await page.getByRole("link", { name: "Search Rings" }).click();
    await expect(page.getByRole("heading", { name: "Search Rings & Demand Leads" })).toBeVisible();
    await expect(page.getByText("KE-NBO-R001")).toBeVisible();
    await expect(page.getByText("KE-NBO-R002")).toBeVisible();
    await expect(page.getByRole("button", { name: "Approve Ring" })).toBeVisible();
    await expect(page.getByText("Geospatial Demand Leads (3)")).toBeVisible();

    // Open Ring Comparator for KE-NBO-R001
    await page.getByRole("link", { name: /Compare \(4\)/i }).click();
    await expect(
      page.getByRole("heading", { name: "Candidate Decision Comparator" })
    ).toBeVisible();
    await expect(page.getByText("3-Year Site Cost Delta", { exact: true })).toBeVisible();
    await expect(page.getByText("Top Score", { exact: true })).toBeVisible();
    await expect(page.getByText("Lowest 3-Yr Cost", { exact: true })).toBeVisible();
    await expect(page.getByText("Rider Demand & Access", { exact: true })).toBeVisible();
    await expect(page.getByText("Ecosystem Partner Viability", { exact: true })).toBeVisible();

    // Expand 14-Criterion Matrix
    await page.getByRole("button", { name: /Detailed 14-Criterion Score Matrix/i }).click();
    await expect(page.getByText("Proximity to Rider Hubs")).toBeVisible();

    // 4. Candidates Pipeline & Candidate Detail Workspace
    await page.getByRole("link", { name: "Candidates Pipeline" }).click();
    await expect(page.getByRole("heading", { name: "Active Candidates Pipeline" })).toBeVisible();
    await expect(page.getByRole("link", { name: "KE-NBO-R001-A" })).toBeVisible();
    await expect(page.getByRole("link", { name: "KE-NBO-R001-B" })).toBeVisible();
    await expect(page.getByRole("link", { name: "KE-NBO-R001-C" })).toBeVisible();

    // Toggle Funnel board view and back to Table
    await page.getByRole("button", { name: "Funnel" }).click();
    await expect(page.locator("span", { hasText: /^4A Site Lock$/ }).first()).toBeVisible();
    await page.getByRole("button", { name: "Table" }).click();

    // Open KE-NBO-R001-A Workspace
    await page.getByRole("link", { name: "KE-NBO-R001-A" }).click();
    await expect(
      page.getByRole("heading", { name: "Mwiki Road Corner Yard (Plot 42)" })
    ).toBeVisible();
    await expect(page.getByLabel("Candidate lifecycle stage")).toBeVisible();
    await expect(page.getByText("88.80").first()).toBeVisible();

    // 100-Point Rubric Tab (default for KO-passed candidate): check categories A-E, 1/3/5 anchors, live preview
    await expect(page.getByRole("tab", { name: /100-Point Rubric/i })).toHaveAttribute(
      "aria-selected",
      "true"
    );
    await expect(page.getByText("Weight: 30%")).toBeVisible();
    await expect(page.getByText("Weight: 25%")).toBeVisible();
    await expect(page.getByText("Weight: 20%")).toBeVisible();
    await expect(page.getByText("Weight: 15%")).toBeVisible();
    await expect(page.getByText("Weight: 10%")).toBeVisible();

    await page.getByRole("button", { name: "Show All 1/3/5 Anchors" }).click();
    await expect(page.getByText("1 — Poor").first()).toBeVisible();
    await expect(page.getByText("3 — Acceptable").first()).toBeVisible();
    await expect(page.getByText("5 — Ideal").first()).toBeVisible();

    // Verify instant client-side score preview updates without saving
    const firstCriterionGroup = page.getByRole("group", {
      name: /Score 1 to 5 for Proximity to Rider Hubs/i,
    });
    await firstCriterionGroup.getByRole("button", { name: "3" }).click();
    await expect(page.getByText(/unsaved/i)).toBeVisible();
    await page.getByRole("button", { name: "Reset" }).click();
    await expect(page.getByText(/unsaved/i)).toBeHidden();

    // Knockouts Tab: verify 7 rules + Move to Graveyard modal
    await page.getByRole("tab", { name: /Knockouts \(7 Rules\)/i }).click();
    await expect(page.getByText("Stage 0 Hard Knockouts (7/7 Cleared)")).toBeVisible();
    await expect(page.getByText("No High-Voltage Wayleave")).toBeVisible();
    await expect(page.getByRole("button", { name: "Admin Waive" }).first()).toBeVisible();
    await page.getByRole("button", { name: "Move to Graveyard" }).first().click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(page.getByText("Structured Reason Codes *")).toBeVisible();
    await page.getByRole("button", { name: "Cancel" }).click();

    // Economics & Overview Tab: verify Cost Delta, PVGIS, Landlord (unmasked for Admin), Audit Log
    await page.getByRole("tab", { name: /Economics & Overview/i }).click();
    await expect(page.getByText("1985 kWh/m²/yr")).toBeVisible();
    await expect(page.getByText("Kasarani Mwiki Commercial Plots Ltd")).toBeVisible();
    await expect(page.getByText("LR/12715/4289")).toBeVisible();

    // 5. Graveyard Page
    await page.getByRole("link", { name: "Graveyard" }).click();
    await expect(page.getByRole("heading", { name: "Rejected / Graveyard Layer" })).toBeVisible();
    await expect(page.getByText("Ngumba Drainage Basin Lot")).toBeVisible();
    await expect(page.getByRole("button", { name: "Reopen Lot" })).toBeVisible();

    expect(pageErrors, `Uncaught page errors: ${pageErrors.join("; ")}`).toEqual([]);
    expect(failedApiCalls, `Failed API calls: ${failedApiCalls.join("; ")}`).toEqual([]);
  });

  test("VIEWER (Investor) role hides mutation controls & masks Landlord PII across all views", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    const failedApiCalls: string[] = [];

    page.on("pageerror", (err) => pageErrors.push(err.message));
    page.on("response", (res) => {
      if (res.url().includes("127.0.0.1:8000") && res.status() >= 400) {
        failedApiCalls.push(`${res.status()} ${res.request().method()} ${res.url()}`);
      }
    });

    await stubExternalMapTiles(page);
    await loginAsAdmin(page);

    // Go to Investor Summary first and switch to VIEWER via Dev Role Switcher
    await page.getByRole("link", { name: "Investor Summary" }).click();
    await expect(
      page.getByRole("heading", { name: "Nairobi Rollout Pipeline Summary" })
    ).toBeVisible();
    await expect(page.getByText("Kasarani Mwiki Commercial Plots Ltd")).toBeVisible();

    // Switch role to VIEWER — Elena Lindqvist
    await page.locator("#dev-role-switcher").selectOption("investor@voltbay.ke");

    // Verify KPI cards, embedded map, read-only banner & Landlord PII masking on Investor Summary
    await expect(page.getByText("Active Search Rings")).toBeVisible();
    await expect(page.getByText("Scouted Lots")).toBeVisible();
    await expect(page.getByText("Green Finalists")).toBeVisible();
    await expect(page.getByText("Graveyard Saves")).toBeVisible();
    await expect(page.getByText("Pipeline Coverage Map — Nairobi")).toBeVisible();
    await expect(page.getByText("Masked (Investor View)").first()).toBeVisible();
    await expect(page.getByText("Kasarani Mwiki Commercial Plots Ltd")).toHaveCount(0);

    // Verify Map View hides Drop New Pin & Create Ring
    await page.getByRole("link", { name: "Map View" }).click();
    await expect(page.locator("canvas.maplibregl-canvas")).toBeVisible();
    await expect(page.getByRole("button", { name: "Drop New Pin" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Create Ring" })).toHaveCount(0);

    // Verify Search Rings hides Create Ring & Approve Ring
    await page.getByRole("link", { name: "Search Rings" }).click();
    await expect(page.getByRole("heading", { name: "Search Rings & Demand Leads" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Create Ring on Map" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Approve Ring" })).toHaveCount(0);

    // Verify Graveyard hides Reopen Lot
    await page.getByRole("link", { name: "Graveyard" }).click();
    await expect(page.getByText("Ngumba Drainage Basin Lot")).toBeVisible();
    await expect(page.getByRole("button", { name: "Reopen Lot" })).toHaveCount(0);

    // Verify Candidate Workspace hides Save / Transition / Reject controls & masks Landlord PII
    await page.getByRole("link", { name: "Candidates Pipeline" }).click();
    await expect(page.getByRole("link", { name: "Drop Pin on Map" })).toHaveCount(0);
    await page.getByRole("link", { name: "KE-NBO-R001-A" }).click();
    await expect(
      page.getByRole("heading", { name: "Mwiki Road Corner Yard (Plot 42)" })
    ).toBeVisible();
    await expect(page.getByRole("button", { name: /Save Rubric Scores/i })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Move to Graveyard/i })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Advance →/i })).toHaveCount(0);

    await page.getByRole("tab", { name: /Knockouts \(7 Rules\)/i }).click();
    await expect(page.getByRole("button", { name: /Save Knockouts/i })).toHaveCount(0);

    await page.getByRole("tab", { name: /Economics & Overview/i }).click();
    await expect(page.getByText("PII Masked", { exact: true })).toBeVisible();
    await expect(page.getByText("Restricted (Investor View)")).toBeVisible();
    await expect(page.getByText("Kasarani Mwiki Commercial Plots Ltd")).toHaveCount(0);
    await expect(page.getByText("LR/12715/4289")).toHaveCount(0);

    expect(pageErrors, `Uncaught page errors: ${pageErrors.join("; ")}`).toEqual([]);
    expect(failedApiCalls, `Failed API calls: ${failedApiCalls.join("; ")}`).toEqual([]);
  });
});
