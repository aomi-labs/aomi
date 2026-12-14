import type {
  AomiOAuthGrant,
  AomiOAuthTokenProvider,
  AomiOAuthGrantManager,
  AomiOAuthResource,
} from "../authorization";
import { createPaymentClient, type PaymentTerms } from "../payment";
import { wrapFetchWithPayment } from "@x402/fetch";

export interface RequestOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
}
export interface WriteOptions extends RequestOptions {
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
/** Use an existing REST grant, or delegate refresh and persistence to the grant manager. */
export function oauth(
  source: AomiOAuthGrantManager | { grant: AomiOAuthGrant },
): AomiOAuthTokenProvider {
  return "tokenProvider" in source
    ? source.tokenProvider
    : async () => source.grant;
}
export type Payment = {
  method: "credits" | ReturnType<typeof x402>;
  maxPrice: string;
};

export interface ClientOptions extends RequestOptions {
  auth?: AomiOAuthTokenProvider;
  environment?: "production" | "staging";
  fetch?: typeof globalThis.fetch;
  payment?: Payment;
  agent?: string;
}

export class AomiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status?: number,
    readonly retryable = false,
    readonly fix?: string,
    next: unknown[] = [],
  ) {
    super(message);
    this.name = "AomiError";
    this.#next = next;
  }
  #next: unknown[];
  get next() {
    return this.#next;
  }
  toJSON() {
    return { code: this.code, status: this.status, retryable: this.retryable };
  }
}

export class PaymentRequired extends AomiError {
  #challenge: string | null;
  get x402() {
    return this.#challenge;
  }
  constructor(error: AomiError, challenge: string | null) {
    super(
      error.code,
      error.message,
      402,
      error.retryable,
      error.fix,
      error.next,
    );
    this.name = "PaymentRequired";
    this.#challenge = challenge;
  }
}

export function atomic(usdc: string) {
  if (!/^\d+(?:\.\d{1,6})?$/.test(usdc))
    throw new TypeError("Expected USDC with at most six decimals");
  const [whole, fraction = ""] = usdc.split(".");
  return BigInt(whole + fraction.padEnd(6, "0"));
}

export class Transport {
  #config: ClientOptions;
  readonly environment: "production" | "staging";
  constructor(config: ClientOptions) {
    this.#config = config;
    this.environment = config.environment ?? "production";
    if (!["production", "staging"].includes(this.environment))
      throw new TypeError("Invalid environment");
  }

  get authenticated() {
    return !!this.#config.auth;
  }

  async #bearer(scope: "aomi:read" | "aomi:act" | "aomi:execute") {
    const portal =
      this.environment === "staging"
        ? "https://staging.aomi.chat"
        : "https://aomi.chat";
    const resource: AomiOAuthResource = `${portal}/v1/pipeline`;
    const token = await this.#config.auth!({ resource, scopes: [scope] });
    if (
      !token ||
      !token.accessToken ||
      token.expiresAt <= Date.now() ||
      token.tokenType === "DPoP" ||
      (token.resource !== resource && token.resource !== portal + "/v1")
    )
      throw new AomiError(
        "invalid_token",
        "An unexpired REST bearer for this environment is required",
      );
    const allowed =
      scope === "aomi:execute"
        ? ["aomi:execute"]
        : scope === "aomi:act"
          ? ["aomi:act", "aomi:execute"]
          : ["aomi:read", "aomi:act", "aomi:execute"];
    if (!allowed.some((s) => token.scopes.includes(s)))
      throw new AomiError("insufficient_scope", "Missing " + scope);
    return token.accessToken;
  }

  async send<T>(
    path: string,
    opts: WriteOptions,
    body?: object,
    cap?: string,
    checkout?: { price: string; payment?: Payment },
  ): Promise<T> {
    const origin =
      this.environment === "staging"
        ? "https://api-staging.aomi.dev"
        : "https://api.aomi.dev";
    const headers = new Headers({ Accept: "application/json" });
    const account =
      this.authenticated && !cap && !path.startsWith("/v1/catalog");
    const payment = checkout?.payment ?? this.#config.payment;
    if (checkout && account && payment?.method !== "credits")
      throw new AomiError(
        "payment_required",
        "Choose credits with an explicit maximum for this account Build",
      );
    if (checkout && !account && payment?.method === "credits")
      throw new AomiError("account_required", "Anonymous Builds require x402");
    if (
      checkout &&
      payment &&
      BigInt(checkout.price) > atomic(payment.maxPrice)
    )
      throw new AomiError("price_above_limit", "Build exceeds maxPrice");
    if (cap) headers.set("Authorization", "Bearer " + cap);
    else if (account)
      headers.set(
        "Authorization",
        "Bearer " +
          (await this.#bearer(
            path.endsWith("/commit")
              ? "aomi:execute"
              : path.endsWith("/retrieve")
                ? "aomi:act"
                : "aomi:read",
          )),
      );
    if (body) {
      headers.set("Content-Type", "application/json");
      headers.set(
        "Idempotency-Key",
        opts.idempotencyKey ?? crypto.randomUUID(),
      );
    }
    const signals = [
      AbortSignal.timeout(opts.timeoutMs ?? this.#config.timeoutMs ?? 30000),
    ];
    if (this.#config.signal) signals.push(this.#config.signal);
    if (opts.signal) signals.push(opts.signal);
    const request = new Request(origin + path, {
      method: body ? "POST" : "GET",
      headers,
      body: JSON.stringify(
        account && (path.endsWith("/retrieve") || path.endsWith("/commit"))
          ? { ...body, max_price_atomic: checkout?.price ?? "0" }
          : body,
      ),
      signal: AbortSignal.any(signals),
      credentials: "omit",
      redirect: "error",
    });
    let send = this.#config.fetch ?? globalThis.fetch;
    if (checkout && payment && payment.method !== "credits") {
      const { wallet, terms } = payment.method;
      const payer = createPaymentClient(wallet, {
        ...terms,
        amount: checkout.price,
      });
      if (!payer) throw new TypeError("An x402 signing wallet is required");
      // A single Build authorizes at most one payment attempt.
      const fetchImpl = send;
      const pay = wrapFetchWithPayment(fetchImpl, payer);
      send = async (input, init) => {
        try {
          return await pay(input, init);
        } catch {
          request.signal.throwIfAborted();
          throw new AomiError(
            "checkout_failed",
            "Check the Build purchase state before retrying checkout",
          );
        }
      };
    }
    request.signal.throwIfAborted();
    let response: Response;
    let data;
    try {
      response = await send(request);
      data = await response.json().catch(() => {
        request.signal.throwIfAborted();
        return null;
      });
    } catch (error) {
      request.signal.throwIfAborted();
      if (error instanceof AomiError) throw error;
      throw new AomiError(
        "network_error",
        body
          ? "Request outcome unknown. Check the original operation before retrying."
          : "Unable to reach Aomi",
        undefined,
        !body,
      );
    }
    if (!response.ok || !data || data.error) {
      const error = new AomiError(
        data?.code ??
          data?.error?.code ??
          (response.ok ? "invalid_result" : "http_error"),
        data?.reason ??
          data?.error?.message ??
          (typeof data?.error === "string"
            ? data.error
            : "Unexpected Aomi response"),
        response.status,
        data?.retryable ?? response.status === 429,
        data?.fix,
        data?.next,
      );
      if (response.status === 402)
        throw new PaymentRequired(
          error,
          response.headers.get("payment-required"),
        );
      throw error;
    }
    return data as T;
  }
}
