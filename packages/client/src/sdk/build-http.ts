import {
  AomiError,
  AomiApiError,
  apiErrorFields,
  isAomiError,
} from "../api-error";
import type { AomiClient } from "../client";
import { createPaymentClient, type PaymentTerms } from "../payment";
import { wrapFetchWithPayment } from "@x402/fetch";
import type { AomiOptions } from "./aomi";
import type { AomiCommits } from "./commits";

export interface RequestOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  idempotencyKey?: string;
}

export function x402(
  wallet: Parameters<typeof createPaymentClient>[0],
  terms: Required<Omit<PaymentTerms, "amount">>,
) {
  if (!terms?.network || !terms.asset || !terms.payTo)
    throw new TypeError("Pin the x402 network, asset and payee");
  return { kind: "x402" as const, wallet, terms };
}
export type Payment = {
  method: "credits" | "project" | ReturnType<typeof x402>;
  maxPrice: string;
};

export class PaymentRequired extends AomiApiError {
  #challenge: string | null;
  get x402() {
    return this.#challenge;
  }
  constructor(
    code: string,
    message: string,
    response: Response,
    fix?: string,
    next?: unknown[],
  ) {
    super(402, code, message, false, undefined, undefined, fix, next);
    this.name = "PaymentRequired";
    this.#challenge = response.headers.get("payment-required");
  }
}

function payer(
  payment: Payment,
  amount: string,
  account: boolean,
  project: boolean,
) {
  const { method, maxPrice } = payment;
  if (typeof maxPrice !== "string" || !/^\d+(?:\.\d{1,6})?$/.test(maxPrice))
    throw new TypeError("Expected USDC with at most six decimals");
  const [whole, fraction = ""] = maxPrice.split(".");
  if (BigInt(amount) > BigInt(whole + fraction.padEnd(6, "0")))
    throw new AomiError("price_above_limit");
  if (account) {
    if (method !== (project ? "project" : "credits"))
      throw new AomiError("payment_required");
    return;
  }
  if (typeof method === "string" || method.kind !== "x402")
    throw new AomiError("account_required");
  const client = createPaymentClient(method.wallet, {
    ...method.terms,
    amount,
  });
  if (!client) throw new TypeError("An x402 signing wallet is required");
  return client;
}

/** One payment attempt per Build. A retry after an uncertain response starts with a read. */
export class BuildHttp {
  readonly project: boolean;
  readonly authenticated: boolean;
  readonly origin: string;
  #options: AomiOptions;
  constructor(
    private raw: AomiClient,
    readonly commits: AomiCommits,
    options: AomiOptions,
  ) {
    this.#options = { ...options };
    this.origin = raw.buildOrigin;
    this.project = options.auth?.kind === "project";
    this.authenticated = Boolean(this.project || raw.buildFetch);
  }
  async send<T>(
    path: string,
    opts: RequestOptions,
    body?: object,
    cap?: string,
    checkout?: { amount: string; payment?: Payment },
  ): Promise<T> {
    const { auth, fetch: custom } = this.#options;
    const headers = new Headers({ Accept: "application/json" });
    const account =
      !cap && this.authenticated && !path.startsWith("/v1/catalog");
    if (this.project && (cap || path.endsWith("/commit")))
      throw new AomiError("project_forbidden");
    if (cap) {
      if (!/^cap_[^\s]+$/.test(cap)) throw new AomiError("invalid_capability");
      headers.set("Authorization", "Bearer " + cap);
    }
    if (account && auth?.kind === "project")
      headers.set("Authorization", "Bearer " + auth.getKey());
    if (
      !cap &&
      !this.authenticated &&
      !path.startsWith("/v1/catalog") &&
      (auth || this.#options.getAccountBearer)
    )
      throw new AomiError(
        "invalid_token",
        "Code mode requires a REST OAuth grant",
      );
    if (body) {
      headers.set("Content-Type", "application/json");
      headers.set(
        "Idempotency-Key",
        opts.idempotencyKey ?? crypto.randomUUID(),
      );
    }
    const charge = checkout?.amount;
    const signing =
      checkout?.payment && charge && charge !== "0"
        ? payer(checkout.payment, charge, account, this.project)
        : undefined;
    if (account && checkout && charge !== "0" && !checkout.payment)
      throw new AomiError("payment_required");
    const request = new Request(this.origin + path, {
      method: body ? "POST" : "GET",
      headers,
      body: JSON.stringify(
        account && checkout ? { ...body, max_price_atomic: charge } : body,
      ),
      signal: AbortSignal.any([
        AbortSignal.timeout(opts.timeoutMs ?? 30000),
        ...(opts.signal ? [opts.signal] : []),
      ]),
      credentials: "omit",
      redirect: "error",
    });
    const send = (account && this.raw.buildFetch) || custom || globalThis.fetch;
    request.signal.throwIfAborted();
    let response: Response;
    try {
      response = await (signing ? wrapFetchWithPayment(send, signing) : send)(
        request,
      );
    } catch (error) {
      request.signal.throwIfAborted();
      if (isAomiError(error)) throw error;
      throw new AomiApiError(
        0,
        signing ? "checkout_failed" : "network_error",
        body
          ? "Check operation status before retrying"
          : "Unable to reach Aomi",
        !body,
      );
    }
    const data = await response.json().catch(() => null);
    request.signal.throwIfAborted();
    if (!response.ok || !data || data.error || data.code) {
      const fields = apiErrorFields(data);
      const code =
        data?.code ??
        fields.code ??
        (response.ok ? "invalid_result" : "http_error");
      const message = data?.reason ?? fields.message ?? code;
      if (response.status === 402)
        throw new PaymentRequired(
          code,
          message,
          response,
          data?.fix,
          data?.next,
        );
      throw new AomiApiError(
        response.status,
        code,
        message,
        data?.retryable,
        fields.requestId,
        undefined,
        data?.fix,
        data?.next,
      );
    }
    return data;
  }
}
