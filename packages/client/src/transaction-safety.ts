import type { components } from "./generated/agent-v1/types";
import type { AomiHttpMethod, AomiRequestOptions } from "./types";

import { AomiApiError, apiErrorFields } from "./api-error";
import { agentSchemas } from "./generated/agent-v1/schemas";
import { validatePipelineArguments } from "./pipeline/schema";

type Schemas = components["schemas"];
export type TransactionSafetyMode = Schemas["TransactionSafetyMode"];
export type TransactionSafetyPolicy = Schemas["TransactionSafetyPolicy"];
export type TransactionSafetyAssessment = Schemas["GuardAssessment"];
export type TransactionSafetyDecision = Schemas["TransactionSafetyDecision"];
export type TransactionSafetyProjection =
  Schemas["TransactionSafetyProjection"];

/** What people call each mode, strictest first, as every Aomi surface shows it. */
export const TRANSACTION_SAFETY_NAMES: Record<
  TransactionSafetyMode,
  { label: string; description: string }
> = {
  strict: {
    label: "Strict",
    description: "Only actions a protocol guard covers",
  },
  balanced: {
    label: "Balanced",
    description: "Blocks critical guard findings",
  },
  yolo: { label: "Yolo", description: "Runs even when guards flag it" },
};

type RequestResponse = (
  method: AomiHttpMethod,
  path: string,
  options?: AomiRequestOptions,
) => Promise<Response>;

/** Authenticated user control plane, separate from wallet and on-chain policy. */
export class TransactionSafetyTransport {
  constructor(private readonly requestResponse: RequestResponse) {}

  getAccountDefault(): Promise<TransactionSafetyPolicy> {
    return this.request("GET", "/v1/account/transaction-safety");
  }
  setAccountDefault(
    mode: Exclude<TransactionSafetyMode, "yolo">,
    expectedRevision: number,
  ): Promise<TransactionSafetyPolicy> {
    return this.request("PUT", "/v1/account/transaction-safety", {
      mode,
      expectedRevision,
    });
  }
  getThread(threadId: string): Promise<TransactionSafetyPolicy> {
    return this.request(
      "GET",
      "/v1/account/transaction-safety/threads/" + encodeURIComponent(threadId),
    );
  }
  setThread(
    threadId: string,
    mode: TransactionSafetyMode,
    expectedRevision: number,
  ): Promise<TransactionSafetyPolicy> {
    return this.request(
      "PUT",
      "/v1/account/transaction-safety/threads/" + encodeURIComponent(threadId),
      { mode, expectedRevision },
    );
  }
  private async request(
    method: AomiHttpMethod,
    path: string,
    body?: { mode: TransactionSafetyMode; expectedRevision: number },
  ): Promise<TransactionSafetyPolicy> {
    if (
      body &&
      (!Number.isSafeInteger(body.expectedRevision) ||
        body.expectedRevision < 1)
    )
      throw new TypeError(
        "An authoritative positive policy revision is required",
      );
    const response = await this.requestResponse(method, path, {
      body,
      headers: body
        ? { "Content-Type": "application/json", "X-Aomi-CSRF": "1" }
        : undefined,
    });
    if (!response.ok) {
      const fields = apiErrorFields(await response.json().catch(() => null));
      const code = fields.code ?? `http_${response.status}`;
      throw new AomiApiError(
        response.status,
        code,
        code === "owner_session_required"
          ? "This sign-in can't change the guard policy. Change it on Aomi, in Settings › Safety."
          : (fields.message ?? `Transaction safety request failed: ${code}`),
      );
    }
    const value: unknown = await response.json();
    return transactionSafetyPolicy(value);
  }
}

export function transactionSafetyPolicy(
  value: unknown,
): TransactionSafetyPolicy {
  validatePipelineArguments(
    value,
    agentSchemas.TransactionSafetyPolicy,
    agentSchemas,
  );
  return value as TransactionSafetyPolicy;
}
