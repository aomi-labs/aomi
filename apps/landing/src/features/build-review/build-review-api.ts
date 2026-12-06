/**
 * The review page's HTTP side: the link fragment, the Build read with its
 * long-poll, and the paid retrieve (402 → x402 signature → retry).
 *
 * The cap is a bearer for one Build. It only ever travels in the
 * Authorization header and is never logged or put in an error.
 */
import { handlePaymentChallenges } from "@aomi-labs/client";

/** The x402 signer the payment retry uses (the widget's wallet-backed client). */
export type PaymentClient = Parameters<typeof handlePaymentChallenges>[3];

export type BuildState = "ready" | "purchased" | "committed" | "expired";

/** An effect, fee or blocking rule: a sentence, or a record the server describes. */
export type BuildLine = string | Record<string, unknown>;

export type BuildTxPreview = {
  summary: string;
};

export type BuildPrice = {
  asset: string;
  amount_atomic: string;
  unit?: "gas" | "cu";
  quantity?: string;
  rate?: string;
};

export type BuildPolicy = {
  wallet?: string | null;
  passes: boolean;
  blocked_by?: BuildLine[];
  fix?: string;
};

export type BuildPreview = {
  id: string;
  /** `evm:<chain id>` or `solana`. */
  chain: string;
  /**
   * The exact CAIP-2 network: a Solana cluster (mainnet and devnet differ)
   * or `eip155:<id>`. Null when the cluster is unknown.
   */
  network?: string | null;
  digest: string;
  state: BuildState;
  /** Unix seconds. */
  expires_at: number;
  txs: BuildTxPreview[];
  effects: { balances: BuildLine[]; approvals: BuildLine[] } | null;
  fees: { fees: BuildLine[]; gas: BuildLine | null } | null;
  price: BuildPrice;
  policy: BuildPolicy | null;
  /**
   * The address the Build was simulated as (EVM address or Solana public
   * key). Only this wallet can sign the transactions it produced.
   */
  sender?: string | null;
  /**
   * Who signs for `sender`: `aomi` when Aomi holds its key (an Aomi-managed
   * wallet, approved by the account that holds it), else `external`.
   */
  signer?: BuildSigner | null;
  review_url: string;
};

export type BuildSigner = {
  address: string;
  custody: "aomi" | "external";
  /** Only for the account that holds an Aomi-managed sender. */
  yours?: boolean;
  label?: string | null;
  /** Where the holding account signs in to approve an Aomi-managed sender. */
  approve_url?: string;
};

/**
 * The sender when Aomi holds its key. No browser wallet can sign for it,
 * so the page never asks to connect one or to pay.
 */
export function managedSender(build: BuildPreview): BuildSigner | null {
  return build.signer?.custody === "aomi" ? build.signer : null;
}

/** An unsigned EVM transaction: `value` in wei (decimal), `data` as 0x hex. */
export type EvmUnsignedTx = { to: string; value?: string; data?: string };
/** An unsigned Solana transaction: base64 of the serialized transaction. */
export type SvmUnsignedTx = { transaction: string };
export type UnsignedTx = EvmUnsignedTx | SvmUnsignedTx;

export type RetrieveResult = { txs: UnsignedTx[]; receipt: unknown };

/** Every failure the page shows: the API's error shape, or one of the page's own. */
export class ReviewError extends Error {
  readonly code: string;
  readonly reason: string;
  readonly fix: string;
  readonly retryable: boolean;
  constructor(input: {
    code: string;
    reason: string;
    fix: string;
    retryable?: boolean;
  }) {
    super(input.reason);
    this.name = "ReviewError";
    this.code = input.code;
    this.reason = input.reason;
    this.fix = input.fix;
    this.retryable = input.retryable ?? false;
  }
}

export type ReviewLink = { id: string; cap: string };

const BUILD_ID = /^bld_[0-9a-f]{32}$/;
/**
 * Opaque to the page past its prefix; the server checks it. `rcap_` is the
 * review link's cap, narrowed to this one Build; `cap_` is the agent's run
 * cap, which older review links carry.
 */
const CAP = /^r?cap_[A-Za-z0-9_-]{8,1024}$/;

/** Wallet refusals, as wallets and x402 signers word them. */
export const WALLET_REJECTION =
  /user rejected|denied|rejected the request|cancel/i;

/**
 * The Build id from the path and the cap from the fragment of
 * `https://aomi.dev/b/<bld_id>#rcap_…`. Null when either is missing or malformed.
 */
export function parseReviewLink(id: string, hash: string): ReviewLink | null {
  const raw = hash.startsWith("#") ? hash.slice(1) : hash;
  let cap: string;
  try {
    cap = decodeURIComponent(raw).trim();
  } catch {
    return null;
  }
  if (!BUILD_ID.test(id) || !CAP.test(cap)) return null;
  return { id, cap };
}

export const LINK_ERROR = new ReviewError({
  code: "invalid_link",
  reason: "This review link is incomplete.",
  fix: "Open the full link you were given, including the part after #.",
});

/** Long-poll wait the API allows at most. */
export const MAX_WAIT_MS = 25_000;

export type BuildsApi = {
  /** Read the Build; `waitMs` long-polls until it changes. */
  read(waitMs: number, signal?: AbortSignal): Promise<BuildPreview>;
  /**
   * Take the unsigned transactions. A 402 x402 challenge is paid with the
   * client `pay` returns, then the request is sent again with the signature.
   */
  retrieve(input: {
    digest: string;
    clientRequestId: string;
    pay: () => PaymentClient;
  }): Promise<RetrieveResult>;
};

export function createBuildsApi(options: {
  apiBase: string;
  link: ReviewLink;
  fetchImpl?: typeof globalThis.fetch;
}): BuildsApi {
  const fetchImpl =
    options.fetchImpl ?? ((input, init) => globalThis.fetch(input, init));
  const base = options.apiBase.replace(/\/+$/, "");
  const path = `${base}/v1/builds/${encodeURIComponent(options.link.id)}`;
  const authorization = `Bearer ${options.link.cap}`;

  return {
    async read(waitMs, signal) {
      const url = `${path}?wait_ms=${Math.max(0, Math.min(waitMs, MAX_WAIT_MS))}`;
      const response = await send(() =>
        fetchImpl(url, {
          headers: { accept: "application/json", authorization },
          cache: "no-store",
          signal,
        }),
      );
      if (!response.ok) throw await responseError(response);
      return (await response.json()) as BuildPreview;
    },

    async retrieve({ digest, clientRequestId, pay }) {
      const request = new Request(`${path}/retrieve`, {
        method: "POST",
        headers: {
          accept: "application/json",
          authorization,
          "content-type": "application/json",
        },
        body: JSON.stringify({ digest, client_request_id: clientRequestId }),
      });
      let response = await send(() => fetchImpl(request.clone()));
      if (response.status === 402 && response.headers.has("payment-required")) {
        const client = pay();
        response = await send(() =>
          handlePaymentChallenges(request, response, fetchImpl, client),
        );
      }
      if (!response.ok) throw await responseError(response);
      const body = (await response.json()) as RetrieveResult;
      if (!Array.isArray(body.txs))
        throw new ReviewError({
          code: "invalid_response",
          reason: "The transactions came back in a shape this page can't read.",
          fix: "Reload the page and try again.",
          retryable: true,
        });
      return body;
    },
  };
}

async function send(call: () => Promise<Response>): Promise<Response> {
  try {
    return await call();
  } catch (error) {
    if (error instanceof ReviewError) throw error;
    if (error instanceof DOMException && error.name === "AbortError")
      throw error;
    throw paymentOrNetworkError(error);
  }
}

/** Wallet refusals and x402 failures read as what the person did or must do. */
function paymentOrNetworkError(error: unknown): ReviewError {
  const message = error instanceof Error ? error.message : String(error);
  if (WALLET_REJECTION.test(message))
    return new ReviewError({
      code: "signature_rejected",
      reason: "The payment signature was declined in your wallet.",
      fix: "Choose Pay and sign again and approve the signature.",
      retryable: true,
    });
  if (/aborted: price_changed/.test(message))
    return new ReviewError({
      code: "price_changed",
      reason: "The amount requested differs from the price shown.",
      fix: "Reload the page to see the current price before paying.",
      retryable: true,
    });
  if (/Payment terms changed/.test(message))
    return new ReviewError({
      code: "price_changed",
      reason:
        "The payment asked for differs from what this page shows: another amount, asset or network.",
      fix: "Reload the page to see the current price and network before paying.",
      retryable: true,
    });
  if (/wallet (changed|did not sign) the payment|payment transaction this page can't read/.test(message))
    return new ReviewError({
      code: "payment_signature_invalid",
      reason: "Your wallet did not return a signed copy of the payment this page built, so nothing was sent.",
      fix: "Choose Pay and sign again, or pay from another Solana wallet.",
      retryable: true,
    });
  if (/No network\/scheme registered|Unsupported x402/i.test(message))
    return new ReviewError({
      code: "payment_network_unsupported",
      reason: "This Build asks for a payment network this page can't sign for.",
      fix: "Retrieve the Build with an x402 client that supports that network.",
    });
  return new ReviewError({
    code: "network_error",
    reason: "Aomi couldn't be reached.",
    fix: "Check your connection and try again.",
    retryable: true,
  });
}

/** The API's `{code, reason, fix}`, or a plain description of the status. */
export async function responseError(response: Response): Promise<ReviewError> {
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    body = undefined;
  }
  const record =
    body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  const text = (key: string) =>
    typeof record[key] === "string" && record[key] ? record[key] : undefined;
  if (text("code") && text("reason"))
    return new ReviewError({
      code: text("code")!,
      reason: text("reason")!,
      fix: text("fix") ?? "",
      retryable: record.retryable === true,
    });
  return statusError(response.status);
}

function statusError(status: number): ReviewError {
  if (status === 401 || status === 403)
    return new ReviewError({
      code: "forbidden",
      reason: "This link doesn't open this Build.",
      fix: "Ask for a new review link.",
    });
  if (status === 404)
    return new ReviewError({
      code: "not_found",
      reason: "This Build doesn't exist.",
      fix: "Check the link, or ask for a new one.",
    });
  if (status === 402)
    return new ReviewError({
      code: "payment_required",
      reason: "The payment wasn't accepted.",
      fix: "Make sure the paying wallet holds enough USDC, then try again.",
      retryable: true,
    });
  return new ReviewError({
    code: `http_${status}`,
    reason: "Aomi couldn't complete the request.",
    fix: "Try again in a moment.",
    retryable: status >= 500 || status === 429,
  });
}

/**
 * Refuse to sign a challenge for more than the price the page shows: the
 * person agreed to that amount, not to whatever the 402 asks for.
 */
export function withPriceGuard(
  client: PaymentClient,
  price: BuildPrice,
): PaymentClient {
  const hooks = client as {
    onBeforePaymentCreation?: (
      hook: (context: {
        selectedRequirements: { amount?: string };
      }) => Promise<void | { abort: true; reason: string }>,
    ) => unknown;
  };
  hooks.onBeforePaymentCreation?.(async ({ selectedRequirements }) => {
    if (
      !/^\d+$/.test(selectedRequirements.amount ?? "") ||
      BigInt(selectedRequirements.amount!) > BigInt(price.amount_atomic)
    )
      return { abort: true, reason: "price_changed" };
  });
  return client;
}

export function isEvmTx(tx: UnsignedTx): tx is EvmUnsignedTx {
  return typeof (tx as EvmUnsignedTx).to === "string";
}

export function isSvmTx(tx: UnsignedTx): tx is SvmUnsignedTx {
  return typeof (tx as SvmUnsignedTx).transaction === "string";
}

/** `evm:8453` → 8453; anything else → null. */
export function evmChainId(chain: string): number | null {
  const match = /^evm:(\d+)$/.exec(chain);
  const id = match ? Number(match[1]) : Number.NaN;
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export function isSolana(chain: string): boolean {
  return chain === "solana";
}

export function isFree(price: BuildPrice): boolean {
  return /^0+$/.test(price.amount_atomic);
}

/** USDC has six decimals: "12000" → "0.012". */
export function formatAtomic(amount: string, decimals = 6): string {
  if (!/^\d+$/.test(amount)) return amount;
  const padded = amount.padStart(decimals + 1, "0");
  const whole = padded.slice(0, -decimals).replace(/^0+(?=\d)/, "");
  const fraction = padded.slice(-decimals).replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : whole;
}
