import { expect, test } from "@playwright/test";

test.describe("VoltBay Site Planner — Phase 4 Workspace E2E", () => {
  test("TSS, Contracts & Warning Badges, Permits Checklist, Document Vault & NTP Gate Readiness", async ({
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

    // Login as Admin
    await page.goto("/");
    await page.getByRole("button", { name: /Wanjiku Mwangi/i }).click();
    await expect(page.getByRole("navigation", { name: "Main navigation" })).toBeVisible();

    // Open seeded finalist KE-NBO-R001-A
    await page.getByRole("link", { name: "Candidates Pipeline" }).click();
    await page.getByRole("link", { name: "KE-NBO-R001-A" }).click();
    await expect(
      page.getByRole("heading", { name: "Mwiki Road Corner Yard (Plot 42)" })
    ).toBeVisible();

    // 1. TSS Tab
    await page.getByRole("tab", { name: /^TSS/i }).click();
    await expect(page.getByText("KPLC-NBO-KAS-TX204").first()).toBeVisible();
    await expect(page.getByLabel("Soil Type")).toHaveValue("COMPACTED_MURRAM");
    await expect(page.getByText("Pumzika Zone Ecosystem Stall Allocation (m²)")).toBeVisible();
    await expect(page.getByText("TSS Engineering Drawings & Transformer Photos")).toBeVisible();

    // 2. Contracts & KYC Tab
    await page.getByRole("tab", { name: /Contracts & KYC/i }).click();
    await expect(page.getByText("Landlord Organization & KYC Verification")).toBeVisible();
    await expect(page.getByText("Ardhisasa Verified")).toBeVisible();
    await expect(page.getByText("All 3 Protected")).toBeVisible();

    // Open Add Contract modal and verify warning badges appear for unchecked clauses
    await page.getByRole("button", { name: /Add Contract \/ Lease/i }).click();
    await expect(page.getByText("Mandatory Risk-Gate Clauses")).toBeVisible();
    await expect(page.getByText("WARNING")).toHaveCount(3);
    await page.getByRole("button", { name: "Cancel" }).click();

    // 3. Permits Tab
    await page.getByRole("tab", { name: /^Permits/i }).click();
    await expect(
      page.getByText("Regulatory & Utility (DSO) Permits Checklist")
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: /Provision Kenya Starter Checklist/i })
    ).toBeVisible();
    await expect(page.getByText("KPLC Grid Interconnection (DSO)")).toBeVisible();
    await expect(page.getByText("Fire Safety (Lithium Charging)")).toBeVisible();

    // 4. Document Vault Tab — upload a real PDF, open authenticated preview modal, then delete
    await page.getByRole("tab", { name: /^Documents/i }).click();
    await expect(page.getByText("Document Vault & Field Photos")).toBeVisible();
    const fileInput = page.locator('input[type="file"]');
    await fileInput.setInputFiles({
      name: "e2e-title-check.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("%PDF-1.4 e2e test document"),
    });
    await expect(page.getByText("e2e-title-check.pdf")).toBeVisible();
    await page.getByRole("button", { name: "Preview" }).first().click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(page.locator('iframe[title="e2e-title-check.pdf"]')).toBeVisible();
    await page.getByRole("button", { name: "Close modal" }).click();
    await page.getByRole("button", { name: "Delete e2e-title-check.pdf" }).click();
    await expect(page.getByText("e2e-title-check.pdf")).toHaveCount(0);

    // 5. NTP & Handoff Tab — verify live gate checklist renders cleanly
    await page.getByRole("tab", { name: /NTP & Handoff/i }).click();
    await expect(
      page.getByText("Stage 4B Ready-to-Build (NTP) Gate Checklist")
    ).toBeVisible();
    await expect(page.getByText("Technical Site Survey (TSS) Approved")).toBeVisible();
    await expect(page.getByText("Ardhisasa Title Verified", { exact: true })).toBeVisible();
    await expect(page.getByText("All Mandatory Permits Approved", { exact: true })).toBeVisible();
    await expect(page.getByText("GATES INCOMPLETE")).toBeVisible();
    await expect(
      page.getByRole("button", { name: /Graduate to Inventory \(Issue NTP\)/i })
    ).toBeDisabled();

    // 6. Verify VIEWER read-only guard on Phase 4 tabs
    await page.locator("#dev-role-switcher").selectOption("investor@voltbay.ke");
    await expect(
      page.getByText(/Only ADMIN users can issue Stage 4B Notice to Proceed/i)
    ).toBeVisible();
    await page.getByRole("tab", { name: /^Documents/i }).click();
    await expect(page.getByRole("button", { name: /Upload File/i })).toHaveCount(0);
    await page.getByRole("tab", { name: /^Permits/i }).click();
    await expect(
      page.getByRole("button", { name: /Provision Kenya Starter Checklist/i })
    ).toHaveCount(0);
    await page.getByRole("tab", { name: /Contracts & KYC/i }).click();
    await expect(page.getByRole("button", { name: /Add Contract \/ Lease/i })).toHaveCount(0);
    await expect(page.getByText("Kasarani Mwiki Commercial Plots Ltd")).toHaveCount(0);

    expect(pageErrors, `Uncaught page errors: ${pageErrors.join("; ")}`).toEqual([]);
    expect(failedApiCalls, `Failed API calls: ${failedApiCalls.join("; ")}`).toEqual([]);
  });
});
