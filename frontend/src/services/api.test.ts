import { describe, expect, it, vi } from "vitest";
import { ApiService } from "./api";

const applicationResponse = {
  application: {
    id: "api-1",
    applicationReference: "LN-api-1",
    applicantName: "Nathalie Ekane",
    branch: "Buea Branch",
    amountXaf: 75000,
    repaymentTermMonths: 6,
    purpose: "Retail stock",
    incomeDocumentationComplete: true,
    status: "RECEIVED",
    submittedAt: "2026-11-22T10:00:00Z",
  },
  auditHistory: [
    {
      eventType: "APPLICATION_RECEIVED",
      actor: "Nadia Mbarga",
      details: "Registered at Buea Branch.",
      occurredAt: "2026-11-22T10:00:00Z",
    },
  ],
};

describe("Spring Boot API adapter", () => {
  const input = {
    applicantName: "Nathalie Ekane",
    branch: "Buea Branch",
    amount: 75000,
    termMonths: 6,
    purpose: "Retail stock",
    previewFlag: true,
  };
  it("attaches bearer tokens and idempotency keys while stripping preview-only input", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        new Response(JSON.stringify(applicationResponse), { status: 201 }),
      );
    const service = new ApiService(
      "http://localhost:8091/api/",
      async () => "staff-access-token",
      vi.fn(),
      fetcher,
    );
    expect(await service.createApplication(input, "intake-key")).toMatchObject({
      id: "api-1",
      reference: "LN-api-1",
      amount: 75000,
      termMonths: 6,
      submittedBy: "Nadia Mbarga",
      status: "ASSESSMENT_PENDING",
    });
    const [url, options] = fetcher.mock.calls[0];
    expect(url).toBe("http://localhost:8091/api/loan-applications");
    expect(options?.headers).toMatchObject({
      Authorization: "Bearer staff-access-token",
      "Idempotency-Key": "intake-key",
      "Content-Type": "application/json",
    });
    expect(JSON.parse(String(options?.body))).not.toHaveProperty("previewFlag");
    expect(JSON.parse(String(options?.body))).toMatchObject({
      amountXaf: 75000,
      repaymentTermMonths: 6,
    });
  });
  it("sends optimistic locking versions and manager reasons to the backend", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(JSON.stringify(applicationResponse)));
    const service = new ApiService(
      "/api/v1",
      async () => "token",
      vi.fn(),
      fetcher,
    );
    await service.decide("task/id", {
      outcome: "APPROVED",
      reason: "Income verified.",
      version: 4,
    });
    expect(fetcher.mock.calls[0][0]).toBe(
      "/api/v1/manager-tasks/task%2Fid/decision",
    );
    expect(fetcher.mock.calls[0][1]?.headers).toMatchObject({
      "If-Match": "4",
    });
    expect(JSON.parse(String(fetcher.mock.calls[0][1]?.body))).toEqual({
      outcome: "APPROVED",
      reason: "Income verified.",
    });
  });
  it("renders audit history returned in the existing Spring Boot detail envelope", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(JSON.stringify(applicationResponse)));
    const service = new ApiService(
      "/api",
      async () => "token",
      vi.fn(),
      fetcher,
    );
    const audit = await service.getAudit("api-1");
    expect(fetcher.mock.calls[0][0]).toBe("/api/loan-applications/api-1");
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      actor: "Nadia Mbarga",
      action: "Application submitted",
      reason: "Registered at Buea Branch.",
      timestamp: "2026-11-22T10:00:00Z",
    });
  });
  it("rejects incompatible application shapes rather than inventing a workflow result", async () => {
    const service = new ApiService(
      "/api",
      async () => "token",
      vi.fn(),
      vi
        .fn()
        .mockResolvedValue(
          new Response(
            JSON.stringify({ application: { id: "bad" }, auditHistory: [] }),
          ),
        ),
    );
    await expect(service.getApplication("bad")).rejects.toMatchObject({
      status: 502,
    });
  });
  it.each([401, 403, 404, 409, 422, 500, 503])(
    "surfaces HTTP %i instead of falling back to preview",
    async (status) => {
      const expired = vi.fn();
      const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
        new Response(
          JSON.stringify({
            message: "Backend rejected this request.",
            fieldErrors: { amount: "Amount is required." },
          }),
          { status },
        ),
      );
      const service = new ApiService(
        "/api/v1",
        async () => "token",
        expired,
        fetcher,
      );
      await expect(
        service.getApplications({ page: 1, pageSize: 10 }),
      ).rejects.toMatchObject({
        status,
        message: "Backend rejected this request.",
        fieldErrors: { amount: "Amount is required." },
      });
      expect(expired).toHaveBeenCalledTimes(status === 401 ? 1 : 0);
    },
  );
  it("makes network unavailability explicit", async () => {
    const service = new ApiService(
      "/api/v1",
      async () => "token",
      vi.fn(),
      vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    );
    await expect(service.getDisbursements()).rejects.toMatchObject({
      status: 503,
      message: expect.stringContaining("No preview data"),
    });
  });
  it("surfaces invalid server responses", async () => {
    const service = new ApiService(
      "/api/v1",
      async () => "token",
      vi.fn(),
      vi.fn().mockResolvedValue(new Response("not JSON")),
    );
    await expect(service.getTasks()).rejects.toMatchObject({ status: 502 });
  });
  it("does not send a request when token refresh fails", async () => {
    const fetcher = vi.fn();
    const service = new ApiService(
      "/api/v1",
      async () => {
        throw new Error("Expired session");
      },
      vi.fn(),
      fetcher,
    );
    await expect(service.getBranches()).rejects.toThrow("Expired session");
    expect(fetcher).not.toHaveBeenCalled();
  });
});
