import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";

async function switchRole(page: Page, role: string) {
  await page.getByLabel("Preview role", { exact: true }).selectOption(role);
}
async function create(
  page: Page,
  name: string,
  amount: number,
  flagged = false,
) {
  await page.goto("/applications/new");
  await page.getByLabel("Applicant full name").fill(name);
  await page
    .getByLabel("Requested amount", { exact: true })
    .fill(String(amount));
  await page.getByLabel("Repayment term", { exact: true }).fill("6");
  await page
    .getByLabel("Loan purpose")
    .fill("Retail stock for a Buea provision shop.");
  await page
    .getByLabel("Income documentation", { exact: true })
    .selectOption(flagged ? "false" : "true");
  await page
    .getByRole("button", { name: "Submit application", exact: true })
    .click();
  await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
  return new URL(page.url()).pathname;
}
test("officer intake, flagged review, manager decisions, unique payouts, persistence and Auditor restrictions", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Portfolio overview" }),
  ).toBeVisible();
  const autoPath = await create(page, "Nathalie Ekane", 75000);
  await expect(
    page
      .locator(".decision-outcome")
      .getByText("Application approved", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Simulated disbursement recorded", { exact: true }),
  ).toHaveCount(2);
  const autoId = autoPath.split("/").at(-1);
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Nathalie Ekane", exact: true }),
  ).toBeVisible();
  expect(
    await page.evaluate((id) => {
      const db = JSON.parse(localStorage.getItem("loa.preview.records.v1")!);
      return db.events.filter(
        (event: { applicationId: string; action: string }) =>
          event.applicationId === id &&
          event.action === "Simulated disbursement recorded",
      ).length;
    }, autoId),
  ).toBe(1);

  const flaggedPath = await create(page, "Caroline Tanyi", 85000, true);
  await expect(
    page.getByText("Awaiting branch manager decision", { exact: true }),
  ).toBeVisible();
  await expect(
    page
      .locator(".flag-list")
      .getByText("Incomplete income documentation", { exact: true }),
  ).toBeVisible();
  await switchRole(page, "BRANCH_MANAGER");
  await page.goto("/reviews");
  await expect(
    page.getByRole("heading", { name: "Branch Manager Review", exact: true }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Samuel Agbor", exact: true }).click();
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(
    page.getByRole("dialog", { name: "Approve application" }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Confirm approval", exact: true })
    .click();
  await expect(
    page.getByText("Enter a reason for this decision."),
  ).toBeVisible();
  await page
    .getByLabel("Decision reason")
    .fill("Verified trading income supports repayment of the freezer loan.");
  await page
    .getByRole("button", { name: "Confirm approval", exact: true })
    .click();
  await expect(
    page
      .locator(".decision-outcome")
      .getByText("Application approved", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText(
      "Verified trading income supports repayment of the freezer loan.",
      { exact: true },
    ),
  ).toHaveCount(2);
  await expect(
    page.getByRole("button", { name: "Approve", exact: true }),
  ).toHaveCount(0);
  const approvedId = new URL(page.url()).pathname.split("/").at(-1);
  await page.goto("/reviews");
  await expect(
    page.getByRole("link", { name: "Samuel Agbor", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("link", { name: "Caroline Tanyi", exact: true }).click();
  await page.getByRole("button", { name: "Reject", exact: true }).click();
  await page
    .getByLabel("Decision reason")
    .fill("Income documentation could not be verified.");
  await page
    .getByRole("button", { name: "Confirm rejection", exact: true })
    .click();
  await expect(
    page
      .locator(".decision-outcome")
      .getByText("Application rejected", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("No disbursement", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Income documentation could not be verified.", {
      exact: true,
    }),
  ).toHaveCount(2);
  const rejectedId = flaggedPath.split("/").at(-1);
  const payouts = await page.evaluate(
    ({ approvedId, rejectedId }) => {
      const db = JSON.parse(localStorage.getItem("loa.preview.records.v1")!);
      return {
        approved: db.applications.filter(
          (a: { id: string; disbursement?: unknown }) =>
            a.id === approvedId && a.disbursement,
        ).length,
        rejected: db.applications.filter(
          (a: { id: string; disbursement?: unknown }) =>
            a.id === rejectedId && a.disbursement,
        ).length,
      };
    },
    { approvedId, rejectedId },
  );
  expect(payouts).toEqual({ approved: 1, rejected: 0 });

  await page.goto("/");
  await page.getByLabel("Overview date range").selectOption("0");
  const expected = await page.evaluate(() => {
    const db = JSON.parse(localStorage.getItem("loa.preview.records.v1")!);
    return {
      count: db.applications.length,
      approved: db.applications.filter(
        (a: { status: string }) => a.status === "APPROVED",
      ).length,
    };
  });
  await expect(
    page
      .locator(".metric")
      .filter({ hasText: "Applications received" })
      .locator(".metric-number"),
  ).toHaveText(String(expected.count));
  await expect(
    page
      .locator(".metric")
      .filter({ hasText: "Includes automatic approvals" })
      .locator(".metric-number"),
  ).toHaveText(String(expected.approved));
  await switchRole(page, "AUDITOR");
  await expect(
    page.getByRole("link", { name: "New application", exact: true }),
  ).toHaveCount(0);
  await page.goto("/applications/new");
  await expect(
    page.getByRole("heading", { name: "Access restricted" }),
  ).toBeVisible();
  await page.goto("/reviews");
  await expect(
    page.getByRole("heading", { name: "Access restricted" }),
  ).toBeVisible();
  await page.goto(autoPath);
  await expect(
    page.getByRole("heading", { name: "Audit History" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Approve", exact: true }),
  ).toHaveCount(0);
  await page.reload();
  await expect(page.getByLabel("Preview role", { exact: true })).toHaveValue(
    "AUDITOR",
  );
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  const signOutDialog = page.getByRole("dialog", {
    name: "Sign out?",
    exact: true,
  });
  await expect(signOutDialog).toBeVisible();
  await expect(
    signOutDialog.getByRole("button", { name: "Cancel", exact: true }),
  ).toBeFocused();
  await signOutDialog
    .getByRole("button", { name: "Cancel", exact: true })
    .click();
  await expect(signOutDialog).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "Audit History" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(signOutDialog).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Sign out", exact: true }),
  ).toBeFocused();
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  const signOutAccessibility = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  expect(
    signOutAccessibility.violations.map((violation) => violation.id),
  ).toEqual([]);
  await page.screenshot({
    path: "test-results/sign-out-confirmation.png",
    fullPage: true,
  });
  await page
    .getByRole("button", { name: "Confirm sign out", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Staff sign-in" }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Staff sign-in" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Enter preview workspace" }).click();
  await page.goto(autoPath);
  await expect(
    page.getByRole("heading", { name: "Nathalie Ekane", exact: true }),
  ).toBeVisible();
});
test("records support search, filters, pagination, empty states and validation", async ({
  page,
}) => {
  await page.goto("/applications");
  await expect(page.locator("tbody tr")).toHaveCount(10);
  await page.getByRole("button", { name: "Next page", exact: true }).click();
  await expect(page.getByText("Page 2 of 4", { exact: true })).toBeVisible();
  await page.getByLabel("Search by reference or applicant").fill("Joy Etoa");
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await page.getByLabel("Filter by status").selectOption("REJECTED");
  await expect(
    page.getByRole("heading", { name: "No applications found" }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Clear filters", exact: true })
    .first()
    .click();
  await expect(page.locator("tbody tr")).toHaveCount(10);
  await page.getByLabel("Filter by branch").selectOption("Douala Branch");
  await expect(page.locator("tbody tr").first()).toContainText("Douala Branch");
  await page.goto("/applications/new");
  const previousName = await page
    .getByLabel("Applicant full name")
    .inputValue();
  await page.getByRole("button", { name: "Clear form", exact: true }).click();
  await page
    .getByRole("dialog", { name: "Clear application form?" })
    .getByRole("button", { name: "Cancel", exact: true })
    .click();
  await expect(page.getByLabel("Applicant full name")).toHaveValue(
    previousName,
  );
  await page.getByRole("button", { name: "Clear form", exact: true }).click();
  await page
    .getByRole("button", { name: "Confirm clear form", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Submit application", exact: true })
    .click();
  await expect(
    page.getByText("Enter the applicant’s full name."),
  ).toBeVisible();
  await expect(page.getByLabel("Applicant full name")).toBeFocused();
});
test("decision dialog traps focus, closes with Escape, and restores focus", async ({
  page,
}) => {
  await page.goto("/");
  await switchRole(page, "BRANCH_MANAGER");
  await page.goto("/reviews/seed-2");
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(page.getByLabel("Decision reason")).toBeFocused();
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press("Tab");
    expect(
      await page.evaluate(() => !!document.activeElement?.closest("dialog")),
    ).toBe(true);
  }
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Approve", exact: true }),
  ).toBeFocused();
});

test("a stale review refreshes the record without recording a second decision or payout", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await switchRole(page, "BRANCH_MANAGER");
  await page.goto("/reviews/seed-2");
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await page.getByLabel("Decision reason").fill("Verified business income.");
  const other = await context.newPage();
  await other.goto("/reviews/seed-2");
  await other.getByRole("button", { name: "Approve", exact: true }).click();
  await other
    .getByLabel("Decision reason")
    .fill("Review completed by assigned manager.");
  await other
    .getByRole("button", { name: "Confirm approval", exact: true })
    .click();
  await expect(
    other
      .locator(".decision-outcome")
      .getByText("Application approved", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Confirm approval", exact: true })
    .click();
  await expect(page.getByRole("alert")).toContainText(
    "already been completed or changed",
  );
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(
    page
      .locator(".decision-outcome")
      .getByText("Application approved", { exact: true }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () =>
        JSON.parse(
          localStorage.getItem("loa.preview.records.v1")!,
        ).events.filter(
          (e: { applicationId: string; action: string }) =>
            e.applicationId === "seed-2" &&
            e.action === "Simulated disbursement recorded",
        ).length,
    ),
  ).toBe(1);
  await other.close();
});
test("dashboard and forms reflow on mobile, landscape, and 200% equivalent viewport", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Portfolio overview" }),
  ).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.screenshot({
    path: "test-results/overview-desktop.png",
    fullPage: true,
  });
  for (const size of [
    { width: 640, height: 450 },
    { width: 320, height: 740 },
    { width: 844, height: 390 },
  ]) {
    await page.setViewportSize(size);
    const layout = await page.evaluate(() => ({
      width: document.documentElement.scrollWidth,
      viewport: innerWidth,
      overflow: [...document.querySelectorAll("body *")]
        .filter((el) => {
          const rect = el.getBoundingClientRect();
          return rect.right > innerWidth + 1 && rect.width > innerWidth / 2;
        })
        .map((el) => ({
          tag: el.tagName,
          class: typeof el.className === "string" ? el.className : "svg",
          width: el.getBoundingClientRect().width,
          right: el.getBoundingClientRect().right,
        }))
        .slice(0, 12),
    }));
    expect(layout.width, JSON.stringify(layout)).toBeLessThanOrEqual(
      layout.viewport,
    );
    await expect(
      page.getByRole("heading", { name: "Portfolio overview" }),
    ).toBeVisible();
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({
    path: "test-results/overview-mobile.png",
    fullPage: true,
  });
  await page.getByRole("button", { name: "Open navigation" }).click();
  await expect(
    page.getByRole("link", { name: "Loan applications", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("link", { name: "Loan applications", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Loan applications", exact: true }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.goto("/applications/new");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: "test-results/application-mobile.png",
    fullPage: true,
  });
});
test("corrupt persistent data produces a visible error without reseeding", async ({
  page,
}) => {
  await page.goto("/");
  await page.evaluate(() =>
    localStorage.setItem("loa.preview.records.v1", "{corrupt"),
  );
  await page.reload();
  await expect(page.getByRole("alert")).toContainText(
    "Saved preview records cannot be read",
  );
  expect(
    await page.evaluate(() => localStorage.getItem("loa.preview.records.v1")),
  ).toBe("{corrupt");
});

test("key screens and decision dialogs meet automated WCAG AA checks", async ({
  page,
}) => {
  for (const route of [
    "/",
    "/applications",
    "/applications/new",
    "/applications/seed-1",
    "/disbursements",
  ]) {
    await page.goto(route);
    await expect(page.locator("main h1")).toBeVisible();
    await expect(
      page.getByRole("status").filter({ hasText: "Loading" }),
    ).toHaveCount(0);
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
      .analyze();
    expect(
      results.violations.map((v) => ({
        id: v.id,
        nodes: v.nodes.map((n) => ({
          target: n.target,
          summary: n.failureSummary,
        })),
      })),
      route,
    ).toEqual([]);
  }
  await switchRole(page, "BRANCH_MANAGER");
  await page.goto("/reviews/seed-2");
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  const dialogResults = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  expect(
    dialogResults.violations.map((v) => ({
      id: v.id,
      nodes: v.nodes.map((n) => ({
        target: n.target,
        summary: n.failureSummary,
      })),
    })),
  ).toEqual([]);
});

test("Joy intake example can be cleared and restored; review reasons filter the assigned queue", async ({
  page,
}) => {
  await page.goto("/applications/new");
  await expect(page.getByLabel("Applicant full name")).toHaveValue("Joy Etoa");
  await expect(
    page.getByLabel("Requested amount", { exact: true }),
  ).toHaveValue("75000");
  await expect(page.getByLabel("Repayment term", { exact: true })).toHaveValue(
    "6",
  );
  await expect(page.getByLabel("Branch", { exact: true })).toHaveValue(
    "Buea Branch",
  );
  await page.getByRole("button", { name: "Clear form", exact: true }).click();
  await page
    .getByRole("button", { name: "Confirm clear form", exact: true })
    .click();
  await expect(page.getByLabel("Applicant full name")).toBeEmpty();
  await page
    .getByRole("button", { name: "Use Joy Etoa example", exact: true })
    .click();
  await expect(page.getByLabel("Applicant full name")).toHaveValue("Joy Etoa");
  await expect(page.getByLabel("Loan purpose")).toHaveValue(
    "Purchase retail stock for her shop.",
  );
  await switchRole(page, "BRANCH_MANAGER");
  await page.goto("/reviews");
  await page.getByLabel("Filter by referral reason").selectOption("flags");
  await expect(
    page.getByRole("link", { name: "Marie Fomum", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Samuel Agbor", exact: true }),
  ).toHaveCount(0);
  await page.getByLabel("Filter by referral reason").selectOption("amount");
  await expect(
    page.getByRole("link", { name: "Samuel Agbor", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Marie Fomum", exact: true }),
  ).toHaveCount(0);
});

test("red and charcoal visual review across all reference screens", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1050 });
  for (const [route, name] of [
    ["/", "overview"],
    ["/applications", "applications"],
    ["/applications/new", "joy-intake"],
    ["/applications/seed-1", "joy-detail"],
    ["/disbursements", "disbursements"],
  ]) {
    await page.goto(route);
    await expect(page.locator("main h1")).toBeVisible();
    await expect(
      page.getByRole("status").filter({ hasText: "Loading" }),
    ).toHaveCount(0);
    await page.screenshot({
      path: `test-results/redesign-${name}.png`,
      fullPage: true,
    });
  }
  await switchRole(page, "BRANCH_MANAGER");
  for (const [route, name] of [
    ["/reviews", "review-queue"],
    ["/reviews/seed-2", "samuel-review"],
  ]) {
    await page.goto(route);
    await expect(page.locator("main h1")).toBeVisible();
    await expect(
      page.getByRole("status").filter({ hasText: "Loading" }),
    ).toHaveCount(0);
    await page.screenshot({
      path: `test-results/redesign-${name}.png`,
      fullPage: true,
    });
  }
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await page
    .getByRole("button", { name: "Confirm sign out", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Staff sign-in", exact: true }),
  ).toBeVisible();
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  expect(
    results.violations.map((v) => ({
      id: v.id,
      nodes: v.nodes.map((n) => ({
        target: n.target,
        summary: n.failureSummary,
      })),
    })),
  ).toEqual([]);
  await page.screenshot({
    path: "test-results/redesign-staff-signin.png",
    fullPage: true,
  });
});
