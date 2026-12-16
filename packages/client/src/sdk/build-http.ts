import {
  AomiError,
  AomiApiError,
  apiErrorFields,
  isAomiError,
} from "../api-error";
import { absoluteBase, wrapFetchWithPublicApiAuthorization } from "../client";
import type { AomiClientOptions } from "../types";
import {
  createPaymentClient,
  wrapFetchWithPaymentChallenges,
  type PaymentTerms,
} from "../payment";
import type { projectKey } from "./auth";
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

type Funding = "credits" | "project" | "x402";
function payer(payment: Payment | undefined, amount: string, funding: Funding) {
  if (amount === "0") return;
  if (!payment) {
    if (funding === "x402") return; // Surface the offer without signing.
    throw new AomiError("payment_required");
  }
  const { method, maxPrice } = payment;
  if (typeof maxPrice !== "string" || !/^\d+(?:\.\d{1,6})?$/.test(maxPrice))
    throw new TypeError("Expected USDC with at most six decimals");
  const [whole, fraction = ""] = maxPrice.split(".");
  if (BigInt(amount) > BigInt(whole + fraction.padEnd(6, "0")))
    throw new AomiError("price_above_limit");
  if (funding !== "x402") {
    if (method !== funding) throw new AomiError("payment_required");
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
  readonly origin: string;
  #public: typeof fetch;
  #oauth?: typeof fetch;
  #project?: ReturnType<typeof projectKey>;
  #sessionOnly: boolean;
  readonly accountSession: boolean;
  constructor(
    readonly commits: AomiCommits,
    options: AomiClientOptions,
    project?: ReturnType<typeof projectKey>,
  ) {
    const portal = new URL(absoluteBase(options.baseUrl));
    const hosts: Record<string, string> = {
      "https://aomi.chat": "https://api.aomi.dev",
      "https://staging.aomi.chat": "https://api-staging.aomi.dev",
    };
    const buildApi = new URL(
      options.apiBaseUrl ?? hosts[portal.origin] ?? portal.href,
    );
    this.origin = buildApi.href.replace(/\/$/, "");
    this.#public = options.fetch ?? globalThis.fetch.bind(globalThis);
    this.#project = project;
    this.accountSession = !!options.getAccountBearer?.required;
    this.#sessionOnly = Boolean(options.getAccountBearer);
    if (options.oauth && !options.getAccountBearer?.required)
      this.#oauth = wrapFetchWithPublicApiAuthorization({
        fetch: this.#public,
        oauth: options.oauth,
        baseUrl: options.baseUrl,
        buildApi,
      });
  }
  get project() {
    return Boolean(this.#project);
  }
  get authenticated() {
    return this.project || Boolean(this.#oauth);
  }
  async send<T>(
    path: string,
    opts: RequestOptions,
    body?: object,
    cap?: string,
    checkout?: { amount: string; payment?: Payment },
  ): Promise<T> {
    const headers = new Headers({ Accept: "application/json" });
    let send = this.#public;
    let funding: Funding = "x402";
    if (cap !== undefined) {
      if (this.project) throw new AomiError("project_forbidden");
      if (!/^cap_[^\s]+$/.test(cap)) throw new AomiError("invalid_capability");
      headers.set("Authorization", "Bearer " + cap);
    } else if (!path.startsWith("/v1/catalog")) {
      if (this.#project) {
        if (path.endsWith("/commit")) throw new AomiError("project_forbidden");
        funding = "project";
        headers.set("Authorization", "Bearer " + this.#project.getKey());
      } else if (this.#oauth) {
        funding = "credits";
        send = this.#oauth;
      } else if (this.#sessionOnly) {
        throw new AomiError(
          "invalid_token",
          "Code mode requires a REST OAuth grant",
        );
      }
    }
    if (body) {
      headers.set("Content-Type", "application/json");
      headers.set(
        "Idempotency-Key",
        opts.idempotencyKey ?? crypto.randomUUID(),
      );
    }
    if (checkout) {
      const signing = payer(checkout.payment, checkout.amount, funding);
      if (signing) send = wrapFetchWithPaymentChallenges(send, signing, 1);
      if (funding !== "x402")
        body = { ...body, max_price_atomic: checkout.amount };
    }
    const request = new Request(this.origin + path, {
      method: body ? "POST" : "GET",
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.any([
        AbortSignal.timeout(opts.timeoutMs ?? 30000),
        ...(opts.signal ? [opts.signal] : []),
      ]),
      credentials: "omit",
      redirect: "error",
    });
    request.signal.throwIfAborted();
    let response: Response;
    try {
      response = await send(request);
    } catch (error) {
      request.signal.throwIfAborted();
      if (isAomiError(error)) throw error;
      throw new AomiApiError(
        0,
        checkout?.payment && funding === "x402"
          ? "checkout_failed"
          : "network_error",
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
