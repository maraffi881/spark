import { expect, test } from "@playwright/test";

test.describe("VoltBay Site Planner — Phase 6 Executive Memo & Notification Center E2E", () => {
  test("Search Ring Comparator generates 1-page printable Executive Memo & respects VIEWER PII masking", async ({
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

    // 1. Login as Admin
    await page.goto("/");
    await page.getByRole("button", { name: /Wanjiku Mwangi/i }).click();
    await expect(page.getByRole("navigation", { name: "Main navigation" })).toBeVisible();

    // 2. Navigate to Search Rings → Compare
    await page.getByRole("link", { name: "Search Rings" }).click();
    await page.getByRole("link", { name: /Compare/i }).first().click();
    await expect(
      page.getByRole("heading", { name: "Candidate Decision Comparator" })
    ).toBeVisible();

    // 3. Generate Executive Memo
    const genBtn = page.getByRole("button", { name: /Generate Executive Memo/i });
    await expect(genBtn).toBeEnabled();
    await genBtn.click();

    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText("1-Page Executive Memo")).toBeVisible();
    await expect(dialog.getByText("Primary Rec.")).toBeVisible();
    await expect(dialog.getByText("Backup / Leverage")).toBeVisible();
    await expect(dialog.getByRole("heading", { name: /Executive Recommendation/i })).toBeVisible();
    await expect(dialog.getByRole("button", { name: /Print \/ Save PDF/i })).toBeVisible();
    await expect(dialog.getByRole("button", { name: /Copy MD/i })).toBeVisible();
    await dialog.getByRole("button", { name: "Close memo view" }).click();
    await expect(dialog).toHaveCount(0);

    // 4. Notification Center Bell & Pipeline Chaser Run
    const bellBtn = page.getByRole("button", { name: /Pipeline alerts/i });
    await expect(bellBtn).toBeVisible();
    await bellBtn.click();
    const panel = page.getByRole("region", { name: "Notification Center" });
    await expect(panel).toBeVisible();
    await panel.getByRole("button", { name: /Run Chaser/i }).click();
    await expect(panel.getByText(/Found \d+/)).toBeVisible();
    await panel.getByRole("button", { name: "Close notifications" }).click();
    await expect(panel).toHaveCount(0);

    // 5. Switch to VIEWER and verify Executive Memo masks PII
    await page.locator("#dev-role-switcher").selectOption("investor@voltbay.ke");
    await expect(page.getByText(/Signed in as Elena Lindqvist/i)).toBeVisible();
    await page.getByRole("button", { name: /Generate Executive Memo/i }).click();
    await expect(
      page.getByRole("dialog").getByText("PII Masked", { exact: true })
    ).toBeVisible();
    await page.getByRole("button", { name: "Close memo view" }).click();

    // Verify Run Chaser control is hidden for VIEWER
    await page.getByRole("button", { name: /Pipeline alerts/i }).click();
    await expect(page.getByRole("region", { name: "Notification Center" })).toBeVisible();
    await expect(page.getByRole("button", { name: /Run Chaser/i })).toHaveCount(0);

    expect(pageErrors).toEqual([]);
    expect(failedApiCalls).toEqual([]);
  });
});
