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
export type Payment = { method: ReturnType<typeof x402>; maxPrice: string };

export interface ClientOptions extends RequestOptions {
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
    if (cap) headers.set("Authorization", "Bearer " + cap);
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
      body: JSON.stringify(body),
      signal: AbortSignal.any(signals),
      credentials: "omit",
      redirect: "error",
    });
    let send = this.#config.fetch ?? globalThis.fetch;
    const payment = checkout?.payment ?? this.#config.payment;
    if (checkout && payment) {
      if (BigInt(checkout.price) > atomic(payment.maxPrice))
        throw new AomiError("price_above_limit", "Build exceeds maxPrice");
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
    const response = await send(request);
    const data = await response.json().catch(() => null);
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
