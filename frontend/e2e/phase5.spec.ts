import { execFileSync } from "node:child_process";
import path from "node:path";
import { expect, test } from "@playwright/test";

// Minimal valid 1x1 PNG buffer for photo upload tests
const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64"
);

function cleanupE2eScoutRows() {
  const backendDir = path.resolve(process.cwd(), "../backend");
  const py = path.join(backendDir, ".venv/bin/python");
  const script = `
import asyncio
from sqlalchemy import delete, select
from app.db import async_session_factory, engine
from app.models.site_planner import ActivityAuditLog, Organization, ScoutSubmission, SiteCandidate

async def run():
    async with async_session_factory() as s:
        ids = (await s.execute(select(SiteCandidate.id).where(SiteCandidate.name == "E2E Offline Scout Corner Lot"))).scalars().all()
        if ids:
            await s.execute(delete(ScoutSubmission).where(ScoutSubmission.candidate_id.in_(ids)))
            await s.execute(delete(ActivityAuditLog).where(ActivityAuditLog.entity_id.in_(ids)))
            await s.execute(delete(SiteCandidate).where(SiteCandidate.id.in_(ids)))
        await s.execute(delete(Organization).where(Organization.name == "Beatrice Wanjiru"))
        await s.commit()
    await engine.dispose()

asyncio.run(run())
`;
  execFileSync(py, ["-c", script], { cwd: backendDir, stdio: "inherit" });
}

test.describe("VoltBay Site Planner — Phase 5 Offline Mobile PWA (/scout), AI Draft & GIS Enrichment", () => {
  test.beforeAll(() => {
    cleanupE2eScoutRows();
  });

  test.afterAll(() => {
    cleanupE2eScoutRows();
  });

  test("PWA manifest, mobile 4-step offline capture, IndexedDB queue sync & AI Draft review", async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      permissions: ["geolocation"],
      geolocation: { latitude: -1.2217, longitude: 36.8991 },
    });
    const page = await context.newPage();

    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    // Inject controllable geolocation mock so we can verify >50m warning and <=50m lock
    await page.addInitScript(() => {
      (window as unknown as { __voltbayMockAccuracy: number }).__voltbayMockAccuracy = 88.5;
      Object.defineProperty(navigator, "geolocation", {
        configurable: true,
        value: {
          getCurrentPosition: (success: PositionCallback) => {
            const acc =
              (window as unknown as { __voltbayMockAccuracy: number }).__voltbayMockAccuracy ?? 10.0;
            success({
              coords: {
                latitude: -1.22172,
                longitude: 36.89915,
                accuracy: acc,
                altitude: null,
                altitudeAccuracy: null,
                heading: null,
                speed: null,
                toJSON() {
                  return this;
                },
              },
              timestamp: Date.now(),
              toJSON() {
                return this;
              },
            } as GeolocationPosition);
          },
          watchPosition: () => 0,
          clearWatch: () => {},
        },
      });
    });

    // 1. Verify PWA manifest.webmanifest is served cleanly
    const manifestRes = await page.request.get("/manifest.webmanifest");
    expect(manifestRes.status()).toBe(200);
    const manifest = (await manifestRes.json()) as {
      name: string;
      short_name: string;
      start_url: string;
      display: string;
    };
    expect(manifest.name).toBe("VoltBay Site Planner");
    expect(manifest.short_name).toBe("VoltBay Scout");
    expect(manifest.start_url).toBe("/scout");
    expect(manifest.display).toBe("standalone");

    // 2. Open /scout on mobile viewport and sign in as Field Scout
    await page.goto("/scout");
    await expect(page.getByRole("heading", { name: "VoltBay Field Scout" })).toBeVisible();
    await page.getByRole("button", { name: /Peter Kamau/i }).click();
    await expect(page.getByRole("heading", { name: "Capture Plot Coordinates" })).toBeVisible();

    // Ensure rings have loaded & cached in IndexedDB
    await expect(page.getByText("KE-NBO-R001")).toBeVisible();

    // 3. Step 1: Verify >50m accuracy warning rejects advancing by default
    await page.getByRole("button", { name: /Lock Current GPS Position/i }).click();
    await expect(page.getByText(/Accuracy Too Low \(>50 m\)/i)).toBeVisible();
    await expect(page.getByText("±88.5 m")).toBeVisible();
    await page.getByLabel(/Plot \/ Landmark Name/i).fill("E2E Offline Scout Corner Lot");
    await expect(
      page.getByRole("button", { name: /Re-lock GPS \(≤50 m required\)/i })
    ).toBeDisabled();

    // Now improve GPS accuracy to 9.4m and re-lock
    await page.evaluate(() => {
      (window as unknown as { __voltbayMockAccuracy: number }).__voltbayMockAccuracy = 9.4;
    });
    await page.getByRole("button", { name: /Re-lock High-Accuracy GPS/i }).click();
    await expect(page.getByText("Strong GPS Lock")).toBeVisible();
    await expect(page.getByText("±9.4 m")).toBeVisible();

    await page.getByLabel(/Street \/ Landmark Directions/i).fill("Near Kasarani matatu stage");
    await page.getByRole("button", { name: /Next: 5 Site Photos/i }).click();

    // 4. Step 2: Capture labeled photos with client-side compression & GPS tag
    await expect(page.getByRole("heading", { name: "5 Labeled Site Photos" })).toBeVisible();
    await page.locator("#photo-slot-STREET_ACCESS").setInputFiles({
      name: "street.png",
      mimeType: "image/png",
      buffer: TINY_PNG,
    });
    await page.locator("#photo-slot-LOT_INTERIOR").setInputFiles({
      name: "interior.png",
      mimeType: "image/png",
      buffer: TINY_PNG,
    });
    await page.locator("#photo-slot-TRANSFORMER_POLE").setInputFiles({
      name: "pole.png",
      mimeType: "image/png",
      buffer: TINY_PNG,
    });
    await expect(page.getByText("3 / 5")).toBeVisible();
    await expect(page.getByText("GPS tagged").first()).toBeVisible();
    await page.getByRole("button", { name: /Next: Voice Note & Details/i }).click();

    // 5. Step 3: Attach audio clip + fill quick fields & risk flag
    await expect(page.getByRole("heading", { name: "1-Tap Voice Field Memo" })).toBeVisible();
    await page.locator("#scout-audio-upload").setInputFiles({
      name: "swahili-memo.webm",
      mimeType: "audio/webm",
      buffer: Buffer.concat([
        Buffer.from([0x1a, 0x45, 0xdf, 0xa3]),
        Buffer.from("webm-audio-payload"),
      ]),
    });
    await expect(page.getByText(/Voice memo saved/i)).toBeVisible();

    await page.getByLabel(/Landlord \/ Contact Name/i).fill("Beatrice Wanjiru");
    await page.getByLabel(/Landlord Phone/i).fill("0720 111 222");
    await page.getByLabel(/Asking Rent/i).fill("92000");
    await page.getByLabel(/Rough Usable Area/i).fill("415");
    await page
      .getByLabel(/Typed Field Notes/i)
      .fill("Flat murram plot karibu na stage, KPLC 3-phase transformer 15m away.");
    await page.getByRole("button", { name: /Next: Review & Queue/i }).click();

    // 6. Step 4: Go offline, queue submission into IndexedDB, verify 'Saved Offline'
    await expect(page.getByRole("heading", { name: "Confirm Field Submission" })).toBeVisible();
    await expect(page.getByText(/Idempotency Key:/i)).toBeVisible();

    await context.setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event("offline")));
    await expect(page.getByRole("status").filter({ hasText: "Offline" })).toBeVisible();

    await page.getByRole("button", { name: /Save Offline \(Auto-Sync When Online\)/i }).click();
    await expect(page.getByRole("heading", { name: "Offline Sync Queue" })).toBeVisible();
    await expect(page.getByText("E2E Offline Scout Corner Lot")).toBeVisible();
    await expect(page.getByText("Saved Offline").first()).toBeVisible();

    // 7. Come back online and sync queued submission to backend
    await context.setOffline(false);
    await expect(page.getByText("Synced", { exact: true }).first()).toBeVisible({ timeout: 15_000 });
    const syncedCodeEl = page.getByText(/Draft KE-NBO-R001-/i).first();
    await expect(syncedCodeEl).toBeVisible();

    // Grab link to open the newly created candidate in Desktop Workspace
    const openLink = page.getByRole("link", { name: /Open Candidate/i }).first();
    const candidateHref = await openLink.getAttribute("href");
    expect(candidateHref).toBeTruthy();

    // 8. Switch to Desktop viewport, login as Acquisition Manager, review & apply AI Draft
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(candidateHref!);

    // Switch role to Acquisition Manager so we can apply AI Draft
    await page.locator("#dev-role-switcher").selectOption("acq@voltbay.ke");
    await expect(
      page.getByRole("heading", { name: "E2E Offline Scout Corner Lot" })
    ).toBeVisible();

    // Open the Scout AI Draft tab via the pending AI Draft banner CTA
    await page.getByRole("button", { name: /Review & Apply AI Draft/i }).first().click();
    await expect(page.getByText(/Voice Note & English\/Swahili Transcript/i)).toBeVisible();
    await expect(page.getByText("SKY_VIEW_SHADING")).toBeVisible();

    // Apply AI Draft in 1 click inside the submission review card
    await page.getByRole("article").getByRole("button", { name: /^Review & Apply AI Draft$/i }).click();
    await expect(page.getByText(/AI Draft applied to KE-NBO-R001-/i)).toBeVisible();

    // Open Economics & Overview tab and verify GIS Auto-Enrichment panel + button
    await page.getByRole("tab", { name: /Economics & Overview/i }).click();
    await expect(page.getByText("Spatial & Solar Auto-Enrichment")).toBeVisible();
    await expect(page.getByRole("button", { name: /Re-run GIS Enrichment/i })).toBeVisible();

    expect(pageErrors, `Uncaught page errors: ${pageErrors.join("; ")}`).toEqual([]);
    await context.close();
  });
});
