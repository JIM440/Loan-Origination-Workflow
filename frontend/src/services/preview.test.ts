import { beforeEach, describe, expect, it } from "vitest";
import { branches, inRange, rangeFor } from "../domain";
import type { ApplicationInput, Staff } from "../domain";
import {
  buildOverview,
  createSeed,
  PREVIEW_STORAGE_KEY,
  PreviewService,
  previewStaff,
} from "./preview";

describe("persistent preview lending workflow", () => {
  let items: Map<string, string>;
  let staff: Staff | null;
  let service: PreviewService;
  const input: ApplicationInput = {
    applicantName: "Nathalie Ekane",
    branch: "Buea Branch",
    amount: 75000,
    termMonths: 6,
    purpose: "Retail stock for a food shop",
    incomeDocumentationComplete: true,
  };
  beforeEach(() => {
    items = new Map();
    staff = previewStaff.LOAN_OFFICER;
    service = new PreviewService(
      {
        getItem: (key) => items.get(key) ?? null,
        setItem: (key, value) => {
          items.set(key, value);
        },
      },
      () => staff,
    );
  });
  it("auto-approves 75,000 XAF and creates exactly one simulated payout, including on retried creation", async () => {
    const app = await service.createApplication(input, "unique-intake");
    expect(app.status).toBe("APPROVED");
    expect(app.assessment.outcome).toBe("PASS");
    expect(app.disbursement).toMatchObject({ amount: 75000, simulated: true });
    expect((await service.createApplication(input, "unique-intake")).id).toBe(
      app.id,
    );
    expect(
      (await service.getDisbursements()).filter(
        (p) => p.applicationId === app.id,
      ),
    ).toHaveLength(1);
    const history = await service.getAudit(app.id);
    expect(history.map((e) => e.action)).toEqual([
      "Application submitted",
      "Credit assessment completed",
      "Application automatically approved",
      "Simulated disbursement recorded",
    ]);
    expect(history[0].actor).toBe("Nadia Mbarga");
  });
  it("refers a flagged application below the threshold without a payout", async () => {
    const app = await service.createApplication(
      { ...input, amount: 85000, previewFlag: true },
      "flagged",
    );
    expect(app.status).toBe("IN_REVIEW");
    expect(app.assessment.flags).toContain("Incomplete income documentation");
    expect(app.disbursement).toBeUndefined();
    expect(app.assessment.referralReason).toContain("documentation");
  });
  it("applies the automatic-approval amount boundary", async () => {
    expect(
      (
        await service.createApplication(
          { ...input, amount: 100000 },
          "threshold",
        )
      ).status,
    ).toBe("APPROVED");
    expect(
      (
        await service.createApplication(
          { ...input, amount: 100001 },
          "over-threshold",
        )
      ).status,
    ).toBe("IN_REVIEW");
  });
  it("approves an assigned referral, rejects repeated/stale decisions, and prevents duplicate payouts", async () => {
    const app = await service.createApplication(
      { ...input, amount: 450000 },
      "referral",
    );
    staff = previewStaff.BRANCH_MANAGER;
    expect(
      (await service.getTasks()).some((t) => t.application.id === app.id),
    ).toBe(true);
    await expect(
      service.decide(app.taskId!, {
        outcome: "APPROVED",
        reason: "Verified income supports repayment.",
        version: 0,
      }),
    ).rejects.toMatchObject({ status: 409 });
    const result = await service.decide(app.taskId!, {
      outcome: "APPROVED",
      reason: "Verified income supports repayment.",
      version: 1,
    });
    expect(result.decision).toMatchObject({
      actor: "Emmanuel Nfor",
      automatic: false,
      outcome: "APPROVED",
    });
    expect(result.version).toBe(2);
    await expect(
      service.decide(app.taskId!, {
        outcome: "APPROVED",
        reason: "Repeat approval.",
        version: 1,
      }),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      service.decide(app.taskId!, {
        outcome: "REJECTED",
        reason: "Repeat rejection.",
        version: 2,
      }),
    ).rejects.toMatchObject({ status: 409 });
    expect(
      (await service.getDisbursements()).filter(
        (p) => p.applicationId === app.id,
      ),
    ).toHaveLength(1);
    expect(
      (await service.getAudit(app.id)).filter(
        (e) => e.action === "Application approved",
      ),
    ).toHaveLength(1);
    expect(
      (await service.getTasks()).some((t) => t.application.id === app.id),
    ).toBe(false);
  });
  it("records a rejection and its reason in chronological history without any payout", async () => {
    const app = await service.createApplication(
      { ...input, previewFlag: true },
      "reject",
    );
    staff = previewStaff.BRANCH_MANAGER;
    await service.decide(app.taskId!, {
      outcome: "REJECTED",
      reason: "Income documentation could not be verified.",
      version: app.version,
    });
    const result = await service.getApplication(app.id);
    expect(result.status).toBe("REJECTED");
    expect(result.disbursement).toBeUndefined();
    const audit = await service.getAudit(app.id);
    expect(audit.at(-1)).toMatchObject({
      action: "Application rejected",
      reason: "Income documentation could not be verified.",
      actor: staff.name,
    });
    expect(audit.map((e) => e.timestamp)).toEqual(
      audit.map((e) => e.timestamp).sort(),
    );
    expect(
      (await service.getDisbursements()).some(
        (p) => p.applicationId === app.id,
      ),
    ).toBe(false);
  });
  it("keeps records across service instances (browser refresh)", async () => {
    const created = await service.createApplication(input, "persistent");
    const reloaded = new PreviewService(
      {
        getItem: (key) => items.get(key) ?? null,
        setItem: (key, value) => {
          items.set(key, value);
        },
      },
      () => staff,
    );
    expect(await reloaded.getApplication(created.id)).toEqual(created);
    expect(await reloaded.getAudit(created.id)).toHaveLength(4);
  });
  it("allows an Auditor to read records, assessment, history, and payouts but denies every mutation and queue access", async () => {
    const app = await service.createApplication(
      { ...input, amount: 450000 },
      "readonly",
    );
    staff = previewStaff.AUDITOR;
    expect((await service.getApplication(app.id)).id).toBe(app.id);
    expect(
      (await service.getApplications({ page: 1, pageSize: 10 })).total,
    ).toBeGreaterThan(10);
    expect(await service.getAudit(app.id)).toHaveLength(3);
    expect((await service.getAssessment(app.id)).outcome).toBe("PASS");
    expect((await service.getDisbursements()).length).toBeGreaterThan(0);
    await expect(
      service.createApplication(input, "forbidden"),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      service.decide(app.taskId!, {
        outcome: "APPROVED",
        reason: "Not allowed",
        version: 1,
      }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(service.getTasks()).rejects.toMatchObject({ status: 403 });
  });
  it("restricts decisions to the assigned branch manager", async () => {
    const app = await service.createApplication(
      { ...input, branch: "Douala Branch", amount: 450000 },
      "other-branch",
    );
    staff = previewStaff.BRANCH_MANAGER;
    expect(
      (await service.getTasks()).some((t) => t.application.id === app.id),
    ).toBe(false);
    await expect(
      service.decide(app.taskId!, {
        outcome: "APPROVED",
        reason: "Wrong branch",
        version: 1,
      }),
    ).rejects.toMatchObject({ status: 403 });
  });
  it("requires sign-in and manager reasons", async () => {
    const app = await service.createApplication(
      { ...input, amount: 450000 },
      "reason",
    );
    staff = previewStaff.BRANCH_MANAGER;
    await expect(
      service.decide(app.taskId!, {
        outcome: "REJECTED",
        reason: "  ",
        version: 1,
      }),
    ).rejects.toMatchObject({ status: 422 });
    staff = null;
    await expect(
      service.getApplications({ page: 1, pageSize: 10 }),
    ).rejects.toMatchObject({ status: 401 });
  });
  it.each([
    { amount: -1 },
    { amount: 0 },
    { amount: 75.5 },
    { termMonths: 0 },
    { termMonths: 6.5 },
    { termMonths: 121 },
    { applicantName: " " },
    { purpose: " " },
    { branch: "Unknown branch" },
  ])("validates intake fields: %j", async (patch) => {
    await expect(
      service.createApplication({ ...input, ...patch }, "invalid"),
    ).rejects.toMatchObject({ status: 422 });
  });
  it("supports reference/name search, branch/status/date filters and pagination", async () => {
    expect(
      (
        await service.getApplications({
          page: 1,
          pageSize: 10,
          search: "joy etoa",
        })
      ).items[0].applicantName,
    ).toBe("Joy Etoa");
    const all = await service.getApplications({ page: 1, pageSize: 1000 });
    const ref = all.items[0].reference;
    expect(
      (await service.getApplications({ page: 1, pageSize: 10, search: ref }))
        .total,
    ).toBe(1);
    const filtered = await service.getApplications({
      page: 1,
      pageSize: 100,
      branch: "Buea Branch",
      status: "IN_REVIEW",
      ...rangeFor(30),
    });
    expect(
      filtered.items.every(
        (app) =>
          app.branch === "Buea Branch" &&
          app.status === "IN_REVIEW" &&
          inRange(app.submittedAt, rangeFor(30)),
      ),
    ).toBe(true);
    const page1 = await service.getApplications({ page: 1, pageSize: 10 });
    const page2 = await service.getApplications({ page: 2, pageSize: 10 });
    expect(page1.items).toHaveLength(10);
    expect(page2.items).toHaveLength(10);
    expect(
      page2.items.every((app) => !page1.items.some((a) => a.id === app.id)),
    ).toBe(true);
    expect(branches).toHaveLength(5);
  });
  it("does not silently replace corrupt storage with seed data", async () => {
    items.set(PREVIEW_STORAGE_KEY, "{invalid-json");
    await expect(service.getDisbursements()).rejects.toMatchObject({
      status: 503,
    });
    expect(items.get(PREVIEW_STORAGE_KEY)).toBe("{invalid-json");
  });
  it("surfaces persistent-storage failures instead of reporting successful creation", async () => {
    const broken = new PreviewService(
      {
        getItem: () => null,
        setItem: () => {
          throw new Error("quota");
        },
      },
      () => staff,
    );
    await expect(
      broken.createApplication(input, "quota"),
    ).rejects.toMatchObject({ status: 503 });
  });
});
describe("derived overview and seed portfolio", () => {
  it("contains the required Cameroon scenarios and an approved record awaiting payout", () => {
    const db = createSeed();
    expect(
      db.applications.find((a) => a.applicantName === "Joy Etoa"),
    ).toMatchObject({
      branch: "Buea Branch",
      amount: 75000,
      status: "APPROVED",
      disbursement: { simulated: true },
    });
    expect(
      db.applications.find((a) => a.applicantName === "Samuel Agbor"),
    ).toMatchObject({ amount: 450000, status: "IN_REVIEW" });
    expect(
      db.applications.find((a) => a.applicantName === "Marie Fomum"),
    ).toMatchObject({
      amount: 85000,
      status: "IN_REVIEW",
      assessment: { outcome: "FLAGGED" },
    });
    expect(
      db.applications.find((a) => a.applicantName === "Paul Nkem"),
    ).toMatchObject({ status: "REJECTED" });
    expect(
      db.applications.find((a) => a.applicantName === "Paul Nkem")
        ?.disbursement,
    ).toBeUndefined();
    expect(
      db.applications.some((a) => a.status === "APPROVED" && !a.disbursement),
    ).toBe(true);
  });
  it.each([7, 30, 90, 0])(
    "derives every KPI and chart from the same submission-date cohort: %i days",
    (days) => {
      const db = createSeed();
      const range = rangeFor(days);
      const overview = buildOverview(db, range);
      const apps = db.applications.filter((a) => inRange(a.submittedAt, range));
      expect(overview.received).toBe(apps.length);
      expect(overview.approved).toBe(
        apps.filter((a) => a.status === "APPROVED").length,
      );
      expect(overview.rejected).toBe(
        apps.filter((a) => a.status === "REJECTED").length,
      );
      expect(overview.awaitingReview).toBe(
        apps.filter((a) => a.status === "IN_REVIEW").length,
      );
      expect(overview.disbursements).toBe(
        apps.filter((a) => a.disbursement).length,
      );
      expect(overview.requestedAmount).toBe(
        apps.reduce((sum, app) => sum + app.amount, 0),
      );
      expect(overview.disbursedAmount).toBe(
        apps.reduce((sum, app) => sum + (app.disbursement?.amount || 0), 0),
      );
      expect(
        overview.statuses.reduce((sum, entry) => sum + entry.count, 0),
      ).toBe(apps.length);
      expect(
        overview.volume.reduce((sum, entry) => sum + entry.received, 0),
      ).toBe(apps.length);
      expect(
        overview.volume.reduce((sum, entry) => sum + entry.approved, 0),
      ).toBe(overview.approved);
      expect(
        overview.volume.reduce((sum, entry) => sum + entry.rejected, 0),
      ).toBe(overview.rejected);
      expect(overview.activity.every((e) => inRange(e.timestamp, range))).toBe(
        true,
      );
      expect(
        overview.recentApplications.every((a) => inRange(a.submittedAt, range)),
      ).toBe(true);
    },
  );
  it("handles an empty portfolio without invalid chart values", () => {
    const overview = buildOverview(
      { applications: [], events: [] },
      rangeFor(30),
    );
    expect(overview.received).toBe(0);
    expect(overview.volume.every((v) => v.received === 0)).toBe(true);
  });
});
