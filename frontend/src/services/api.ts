import { ServiceError } from "../domain";
import type {
  ApplicationInput,
  ApplicationQuery,
  Assessment,
  DateRange,
  Disbursement,
  LoanService,
  Overview,
  Page,
  ReviewTask,
} from "../domain";
import { apiStatus, mapApplication, mapAudit, mapStatus } from "./wire";
import type { ApiApplication, ApiApplicationDetail } from "./wire";

export class ApiService implements LoanService {
  constructor(
    private baseUrl: string,
    private token: () => Promise<string>,
    private onExpired: () => void,
    private fetcher: typeof fetch = globalThis.fetch.bind(globalThis),
  ) {}
  private async request<T>(path: string, init?: RequestInit): Promise<T> {
    const token = await this.token();
    let response: Response;
    try {
      response = await this.fetcher(
        `${this.baseUrl.replace(/\/$/, "")}${path}`,
        {
          ...init,
          headers: {
            Accept: "application/json",
            ...(init?.body ? { "Content-Type": "application/json" } : {}),
            ...init?.headers,
            Authorization: `Bearer ${token}`,
          },
          signal: AbortSignal.timeout(15000),
        },
      );
    } catch {
      throw new ServiceError(
        "The lending service is unavailable or timed out. Check your connection and try again. No preview data has been substituted.",
        503,
      );
    }
    if (!response.ok) {
      let body: { message?: string; fieldErrors?: Record<string, string> } = {};
      try {
        body = await response.json();
      } catch {
        /* Non-JSON server errors still surface with their status. */
      }
      if (response.status === 401) this.onExpired();
      const messages: Record<number, string> = {
        401: "Your session has expired. Sign in again to continue.",
        403: "You do not have permission to access this record or perform this action.",
        404: "The requested record was not found.",
        409: "This task was already completed or changed. Refresh the record before continuing.",
        412: "This record changed while you were reviewing it. Refresh before continuing.",
        422: "Check the highlighted fields and try again.",
        503: "The lending service is currently unavailable. Please try again.",
      };
      throw new ServiceError(
        body.message ||
          messages[response.status] ||
          `The lending service returned an error (${response.status}). Please try again.`,
        response.status,
        body.fieldErrors &&
          Object.fromEntries(
            Object.entries(body.fieldErrors).map(([field, message]) => [
              field === "amountXaf"
                ? "amount"
                : field === "repaymentTermMonths"
                  ? "termMonths"
                  : field,
              message,
            ]),
          ),
      );
    }
    try {
      return (await response.json()) as T;
    } catch {
      throw new ServiceError(
        "The lending service returned an invalid response. Please contact support.",
        502,
      );
    }
  }
  async getBranches() {
    const data = await this.request<string[]>("/branches");
    if (
      !Array.isArray(data) ||
      !data.every((branch) => typeof branch === "string")
    )
      throw new ServiceError(
        "The lending service returned an invalid branch list.",
        502,
      );
    return data;
  }
  async getApplications(query: ApplicationQuery) {
    const params = new URLSearchParams();
    Object.entries(query).forEach(([key, value]) => {
      if (value !== undefined && value !== "")
        params.set(
          key,
          String(key === "status" ? apiStatus(query.status || "") : value),
        );
    });
    const response = await this.request<Page<ApiApplication>>(
      `/loan-applications?${params}`,
    );
    return {
      ...response,
      items: response.items.map((record) => mapApplication(record)),
    };
  }
  async getApplication(id: string) {
    const response = await this.request<ApiApplicationDetail>(
      `/loan-applications/${encodeURIComponent(id)}`,
    );
    return mapApplication(response.application, response.auditHistory);
  }
  async createApplication(input: ApplicationInput, idempotencyKey: string) {
    const body = {
      applicantName: input.applicantName,
      branch: input.branch,
      amountXaf: input.amount,
      repaymentTermMonths: input.termMonths,
      purpose: input.purpose,
      incomeDocumentationComplete: input.incomeDocumentationComplete,
    };
    const response = await this.request<ApiApplicationDetail>(
      "/loan-applications",
      {
        method: "POST",
        headers: { "Idempotency-Key": idempotencyKey },
        body: JSON.stringify(body),
      },
    );
    return mapApplication(response.application, response.auditHistory);
  }
  getAssessment(id: string) {
    return this.request<Assessment>(
      `/loan-applications/${encodeURIComponent(id)}/assessment`,
    );
  }
  async getAudit(id: string) {
    return mapAudit(
      await this.request<ApiApplicationDetail>(
        `/loan-applications/${encodeURIComponent(id)}`,
      ),
    );
  }
  async getTasks(): Promise<ReviewTask[]> {
    const tasks =
      await this.request<
        (Omit<ReviewTask, "application"> & { application: ApiApplication })[]
      >("/manager-tasks");
    return tasks.map((task) => ({
      ...task,
      application: mapApplication(task.application),
    }));
  }
  async decide(
    taskId: string,
    input: {
      outcome: "APPROVED" | "REJECTED";
      reason: string;
      version: number;
    },
  ) {
    const response = await this.request<ApiApplicationDetail>(
      `/manager-tasks/${encodeURIComponent(taskId)}/decision`,
      {
        method: "POST",
        headers: { "If-Match": String(input.version) },
        body: JSON.stringify({ outcome: input.outcome, reason: input.reason }),
      },
    );
    return mapApplication(response.application, response.auditHistory);
  }
  async getDisbursements() {
    const data = await this.request<Disbursement[]>("/disbursements");
    if (
      !Array.isArray(data) ||
      !data.every(
        (payout) =>
          payout.simulated === true && Number.isSafeInteger(payout.amount),
      )
    )
      throw new ServiceError(
        "The lending service returned an incompatible simulated payout register.",
        502,
      );
    return data;
  }
  async getOverview(range: DateRange): Promise<Overview> {
    const response = await this.request<
      Omit<Overview, "recentApplications" | "statuses"> & {
        recentApplications: ApiApplication[];
        statuses: { status: string; count: number }[];
      }
    >(
      `/overview?${new URLSearchParams({ from: range.from, to: range.to, ...(range.branch ? { branch: range.branch } : {}) })}`,
    );
    return {
      ...response,
      statuses: response.statuses.map((item) => ({
        ...item,
        status: mapStatus(item.status),
      })),
      recentApplications: response.recentApplications.map((record) =>
        mapApplication(record),
      ),
    };
  }
}
