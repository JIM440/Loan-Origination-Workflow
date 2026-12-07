import { expect, test } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

// These generated local-only credentials are never checked in, logged, or included in traces.
const accountPath = path.resolve(
  process.cwd(),
  "../.local/staff-accounts.json",
);
const accounts = fs.existsSync(accountPath)
  ? (JSON.parse(fs.readFileSync(accountPath, "utf8")).users as {
      username: string;
      password: string;
    }[])
  : [];
type Saved = {
  application: {
    id: string;
    applicationReference: string;
    status: string;
    submittedBy: string;
    submittedBySubject: string;
    incomeDocumentationComplete: boolean;
    disbursement?: { amount: number; simulated: boolean };
    decision?: { actor: string; reviewerSubject: string; reason: string };
    version: number;
  };
  auditHistory: { eventType: string; actor: string; details: string }[];
};

test("actual dashboard, Keycloak, Spring Boot, PostgreSQL and Camunda support all decision paths and direct API permissions", async ({
  page,
  request,
}, testInfo) => {
  test.skip(
    !accounts.length,
    "Run node scripts/setup-keycloak.mjs first. No built-in staff passwords exist.",
  );
  let bearer = "";
  let intakes = 0;
  try {
    page.on("request", async (outgoing) => {
      if (outgoing.url().includes("/api/")) {
        const authorization = (await outgoing.allHeaders())["authorization"];
        if (authorization) bearer = authorization;
        if (
          outgoing.method() === "POST" &&
          new URL(outgoing.url()).pathname === "/api/loan-applications"
        )
          intakes++;
      }
    });
    async function login(username: string) {
      const account = accounts.find((user) => user.username === username)!;
      await page.goto("/");
      await page
        .getByRole("button", {
          name: "Sign in with staff account",
          exact: true,
        })
        .click();
      await page.locator("#username").fill(account.username);
      await page.locator("#password").fill(account.password);
      await page.locator("#kc-login").click();
      await expect(
        page.getByRole("heading", { name: "Portfolio overview" }),
      ).toBeVisible();
      await expect(
        page.getByText("Staff session", { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByLabel("Preview role", { exact: true }),
      ).toHaveCount(0);
      await expect.poll(() => !!bearer).toBe(true);
    }
    async function logout() {
      const completed = page.waitForResponse(
        (response) =>
          response.url().includes("/protocol/openid-connect/logout") &&
          response.status() >= 200 &&
          response.status() < 400,
      );
      await page.getByRole("button", { name: "Sign out", exact: true }).click();
      await page
        .getByRole("button", { name: "Confirm sign out", exact: true })
        .click();
      await completed;
      await page.waitForURL(`${testInfo.project.use.baseURL}/`);
      await expect(
        page.getByRole("heading", { name: "Staff sign-in" }),
      ).toBeVisible();
      bearer = "";
    }
    async function detail(id: string): Promise<Saved> {
      const response = await request.get(`/api/loan-applications/${id}`, {
        headers: { Authorization: bearer },
      });
      expect(response.status()).toBe(200);
      return response.json();
    }
    async function intake(
      name: string,
      amount: number,
      complete: boolean,
      term = 6,
      purpose = "Retail equipment and stock for a Buea provision shop. Integrated verification.",
    ) {
      await page
        .getByRole("link", { name: "New application", exact: true })
        .first()
        .click();
      await page.getByLabel("Applicant full name").fill(name);
      await page
        .getByLabel("Requested amount", { exact: true })
        .fill(String(amount));
      await page
        .getByLabel("Branch", { exact: true })
        .selectOption("Buea Branch");
      await page
        .getByLabel("Repayment term", { exact: true })
        .fill(String(term));
      await page.getByLabel("Loan purpose").fill(purpose);
      await page
        .getByLabel("Income documentation", { exact: true })
        .selectOption(String(complete));
      const before = intakes;
      await expect(
        page.getByRole("button", { name: "Submit application", exact: true }),
      ).toBeEnabled();
      await page
        .getByRole("button", { name: "Submit application", exact: true })
        .click();
      await expect(
        page.getByRole("heading", { name, exact: true }),
      ).toBeVisible();
      expect(intakes - before).toBe(1);
      const id = new URL(page.url()).pathname.split("/").at(-1)!;
      const saved = await detail(id);
      expect(saved.application.submittedBy).toBe("Nadia Mbarga");
      expect(saved.application.submittedBySubject).toBeTruthy();
      expect(saved.auditHistory[0].actor).toBe("Nadia Mbarga");
      expect(saved.application.incomeDocumentationComplete).toBe(complete);
      return id;
    }
    async function waitForStatus(id: string, status: string) {
      await expect
        .poll(async () => (await detail(id)).application.status, {
          timeout: 90000,
          intervals: [1000, 2000],
        })
        .toBe(status);
      await page.goto(`/applications/${id}`);
      await expect(page.locator(".persisted-status")).toContainText(
        status.replaceAll("_", " "),
      );
    }
    async function verifyOnePayout(id: string) {
      await expect
        .poll(async () => !!(await detail(id)).application.disbursement, {
          timeout: 90000,
          intervals: [1000, 2000],
        })
        .toBe(true);
      const saved = await detail(id);
      expect(
        saved.auditHistory.filter(
          (event) => event.eventType === "DISBURSEMENT_SIMULATED",
        ),
      ).toHaveLength(1);
      const response = await request.get("/api/disbursements", {
        headers: { Authorization: bearer },
      });
      expect(response.status()).toBe(200);
      const payouts = (await response.json()) as {
        applicationId: string;
        simulated: boolean;
      }[];
      expect(
        payouts.filter((payout) => payout.applicationId === id),
      ).toHaveLength(1);
      expect(
        payouts.find((payout) => payout.applicationId === id)?.simulated,
      ).toBe(true);
    }

    const run = Date.now().toString().slice(-6);
    await login("officer.buea");
    const automatic = await intake(`Nathalie Ekane ${run}`, 75000, true);
    await waitForStatus(automatic, "APPROVED");
    await verifyOnePayout(automatic);
    await page.reload();
    await expect(
      page.getByRole("heading", { name: `Nathalie Ekane ${run}`, exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText("Simulated disbursement recorded", { exact: true }),
    ).toHaveCount(2);
    const flagged = await intake(`Caroline Tanyi ${run}`, 85000, false);
    await waitForStatus(flagged, "AWAITING_MANAGER_REVIEW");
    expect((await detail(flagged)).application.disbursement).toBeFalsy();
    const approve = await intake(
      "Samuel Agbor",
      450000,
      true,
      12,
      "Purchase a freezer for his shop.",
    );
    await waitForStatus(approve, "AWAITING_MANAGER_REVIEW");
    const samuelReference = (await detail(approve)).application
      .applicationReference;
    await expect(
      page.getByText(samuelReference, { exact: true }).first(),
    ).toBeVisible();
    const reject = await intake(`Estelle Ngono ${run}`, 280000, true);
    await waitForStatus(reject, "AWAITING_MANAGER_REVIEW");
    const officerToken = bearer;
    const wrongBranch = await request.post("/api/loan-applications", {
      headers: { Authorization: officerToken },
      data: {
        applicantName: "Francis Neba",
        branch: "Douala Branch",
        amountXaf: 75000,
        repaymentTermMonths: 6,
        purpose: "Retail stock",
        incomeDocumentationComplete: true,
      },
    });
    expect(wrongBranch.status()).toBe(403);
    await logout();

    await login("manager.buea");
    await page
      .getByRole("link", { name: "Manager review", exact: true })
      .click();
    await page.getByLabel("Search assigned reviews").fill(samuelReference);
    const samuelRow = page
      .getByRole("row")
      .filter({ hasText: samuelReference });
    await expect(samuelRow).toHaveCount(1);
    const tasksResponse = await request.get("/api/manager-tasks", {
      headers: { Authorization: bearer },
    });
    expect(tasksResponse.status()).toBe(200);
    const queue = (await tasksResponse.json()) as {
      id: string;
      application: { id: string; version: number };
    }[];
    const approvalTask = queue.find((task) => task.application.id === approve)!;
    await samuelRow
      .getByRole("link", { name: "Samuel Agbor", exact: true })
      .click();
    await page.getByRole("button", { name: "Approve", exact: true }).click();
    await page
      .getByLabel("Decision reason")
      .fill("Verified business income supports the monthly repayment.");
    await page
      .getByRole("button", { name: "Confirm approval", exact: true })
      .click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await waitForStatus(approve, "APPROVED");
    await verifyOnePayout(approve);
    const approved = await detail(approve);
    expect(approved.application.decision?.actor).toBe("Emmanuel Nfor");
    expect(approved.application.decision?.reviewerSubject).toBeTruthy();
    await expect(
      page.getByRole("heading", { name: "Audit History" }),
    ).toBeVisible();
    await expect(
      page
        .getByText("Verified business income supports the monthly repayment.", {
          exact: true,
        })
        .first(),
    ).toBeVisible();
    await expect(
      page.getByText("Emmanuel Nfor", { exact: false }).first(),
    ).toBeVisible();
    await page.screenshot({
      path: "test-results-integrated/samuel-approved.png",
      fullPage: true,
    });
    await page
      .getByRole("link", { name: "Disbursements", exact: true })
      .click();
    await page.getByLabel("Search disbursements").fill(samuelReference);
    const samuelPayout = page
      .locator("tbody tr")
      .filter({ hasText: samuelReference });
    await expect(samuelPayout).toHaveCount(1);
    await expect(samuelPayout).toContainText("450,000");
    await expect(samuelPayout).toContainText("Simulated");
    await page.screenshot({
      path: "test-results-integrated/samuel-payout.png",
      fullPage: true,
    });
    expect(
      approved.auditHistory.filter(
        (event) => event.eventType === "APPLICATION_MANAGER_APPROVED",
      ),
    ).toHaveLength(1);
    const stale = await request.post(
      `/api/manager-tasks/${approvalTask.id}/decision`,
      {
        headers: {
          Authorization: bearer,
          "If-Match": String(approvalTask.application.version),
        },
        data: {
          outcome: "APPROVED",
          reason: "Repeated request must not be recorded.",
        },
      },
    );
    expect(stale.status()).toBe(409);
    await verifyOnePayout(approve);
    expect(
      (await detail(approve)).auditHistory.filter(
        (event) => event.eventType === "APPLICATION_MANAGER_APPROVED",
      ),
    ).toHaveLength(1);
    await page.goto("/reviews");
    await page
      .getByRole("link", { name: `Estelle Ngono ${run}`, exact: true })
      .click();
    await page.getByRole("button", { name: "Reject", exact: true }).click();
    await page
      .getByLabel("Decision reason")
      .fill("Verified income does not support the requested repayment.");
    await page
      .getByRole("button", { name: "Confirm rejection", exact: true })
      .click();
    await waitForStatus(reject, "REJECTED");
    const rejected = await detail(reject);
    expect(rejected.application.disbursement).toBeFalsy();
    expect(
      rejected.auditHistory.filter(
        (event) => event.eventType === "APPLICATION_MANAGER_REJECTED",
      ),
    ).toHaveLength(1);
    expect(
      rejected.auditHistory.some(
        (event) =>
          event.actor === "Emmanuel Nfor" &&
          event.details ===
            "Verified income does not support the requested repayment.",
      ),
    ).toBe(true);
    await page.screenshot({
      path: "test-results-integrated/rejected-record.png",
      fullPage: true,
    });
    await logout();

    await login("auditor");
    await expect(
      page.getByRole("link", { name: "New application", exact: true }),
    ).toHaveCount(0);
    const auditIntake = await request.post("/api/loan-applications", {
      headers: { Authorization: bearer },
      data: {
        applicantName: "Doris Ndam",
        branch: "Buea Branch",
        amountXaf: 75000,
        repaymentTermMonths: 6,
        purpose: "Retail stock",
        incomeDocumentationComplete: true,
      },
    });
    expect(auditIntake.status()).toBe(403);
    const auditDecision = await request.post(
      `/api/manager-tasks/${approvalTask.id}/decision`,
      {
        headers: { Authorization: bearer, "If-Match": "1" },
        data: {
          outcome: "APPROVED",
          reason: "Read-only accounts cannot decide.",
        },
      },
    );
    expect(auditDecision.status()).toBe(403);
    await page.goto("/applications/new");
    await expect(
      page.getByRole("heading", { name: "Access restricted" }),
    ).toBeVisible();
    await page.goto(`/applications/${automatic}`);
    await expect(
      page.getByRole("heading", { name: "Audit History" }),
    ).toBeVisible();
    await page.reload();
    await expect(
      page.getByText("Simulated disbursement recorded", { exact: true }),
    ).toHaveCount(2);
    const unauthenticated = await request.get("/api/loan-applications");
    expect(unauthenticated.status()).toBe(401);
    await page.goto("/");
    await page.getByLabel("Overview date range").selectOption("0");
    const live = await request.get("/api/overview", {
      headers: { Authorization: bearer },
    });
    expect(live.status()).toBe(200);
    const overview = await live.json();
    await expect(
      page
        .locator(".metric")
        .filter({ hasText: "Applications received" })
        .locator(".metric-number"),
    ).toHaveText(String(overview.received));
    await page.getByLabel("Overview branch").selectOption("Buea Branch");
    const branchLive = await request.get("/api/overview?branch=Buea%20Branch", {
      headers: { Authorization: bearer },
    });
    expect(branchLive.status()).toBe(200);
    await expect(
      page
        .locator(".metric")
        .filter({ hasText: "Applications received" })
        .locator(".metric-number"),
    ).toHaveText(String((await branchLive.json()).received));
    await page.screenshot({
      path: "test-results-integrated/live-overview.png",
      fullPage: true,
    });
    fs.writeFileSync(
      path.resolve(process.cwd(), "../.local/integration-verification.json"),
      JSON.stringify(
        {
          verifiedAt: new Date().toISOString(),
          automatic,
          flagged,
          approve,
          samuelReference,
          reject,
          intakes,
          reviewer: approved.application.decision,
          checks: [
            "Keycloak PKCE browser sign-in/sign-out",
            "one intake per browser submission",
            "automatic approval and one payout",
            "below-threshold incomplete documentation routes to review",
            "manager approval and rejection with authenticated identity",
            "stale decision blocked",
            "Auditor direct API mutations forbidden",
            "branch-scoped intake",
            "unauthenticated API access forbidden",
            "persisted UI after refresh",
            "live overview totals and branch filter",
          ],
        },
        null,
        2,
      ),
    );
  } catch (error) {
    let message =
      error instanceof Error
        ? error.message.split("Browser logs:")[0]
        : "Unexpected verification failure.";
    for (const account of accounts)
      message = message.replaceAll(account.password, "[credential omitted]");
    message = message
      .replace(/https?:\/\/[^\s"'<>]+/g, "[URL omitted]")
      .replace(
        /eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g,
        "[token omitted]",
      );
    throw new Error(message);
  }
});
