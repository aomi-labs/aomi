import type { x402Client, x402HTTPClient } from "@x402/core/client";
import { x402Client as X402Client } from "@x402/core/client";
import type { PaymentRequirements } from "@x402/core/types";
import { ExactEvmScheme } from "@x402/evm/exact/client";
import { wrapFetchWithPayment } from "@x402/fetch";
import {
  ExactSvmScheme,
  SOLANA_DEVNET_CAIP2,
  SOLANA_MAINNET_CAIP2,
  USDC_DEVNET_ADDRESS,
  USDC_MAINNET_ADDRESS,
} from "@x402/svm";
import {
  address,
  getBase64EncodedWireTransaction,
  getBase64Encoder,
  getTransactionDecoder,
  type TransactionPartialSigner,
} from "@solana/kit";
import { getAddress, isAddress } from "viem";
import type { SvmWallet, Wallets } from "./wallet/types";
import type { SvmCluster } from "./wallet-utils";

const MAX_PAYMENT_CHALLENGES = 4;

/**
 * What the payer agreed to. `amount` is the most one payment may take, in the
 * asset's atomic units; `network`, `asset` and `payTo` must match when given.
 */
export type PaymentTerms = {
  amount: string;
  network?: string;
  asset?: string;
  payTo?: string;
};

/**
 * The x402 payer for an Aomi wallet: EVM through the official `exact` scheme
 * (plain EIP-3009 and Circle Gateway), Solana through the official `exact`
 * scheme on each cluster in USDC only (`rpcUrls` for mint and blockhash
 * reads). A challenge off `terms` is refused before any wallet prompt, so a
 * payer never signs past what its caller allowed.
 */
export function createPaymentClient(
  wallet: Wallets & { rpcUrls?: Partial<Record<SvmCluster, string>> },
  terms: PaymentTerms,
): x402Client | undefined {
  const { evm, svm } = wallet;
  const canEvm = Boolean(evm?.signTypedData && isAddress(evm.address));
  const canSvm = Boolean(svm?.signTransaction);
  if (!canEvm && !canSvm) return undefined;
  const client = new X402Client();
  // `terms` is the cap. 2.25's default spend controls would also cap every
  // payment at $1 and drop any asset it doesn't list (Arc USDC).
  client.setSpendControls(false);
  if (canEvm) {
    const scheme = new ExactEvmScheme({
      address: getAddress(evm!.address) as `0x${string}`,
      signTypedData: async (typedData) => {
        const result = await evm!.signTypedData!({
          typedData: typedData as Record<string, unknown>,
        });
        return (
          typeof result === "string" ? result : result.signature
        ) as `0x${string}`;
      },
    });
    client.register("eip155:*", {
      scheme: "exact",
      createPaymentPayload: (version, requirements) =>
        scheme.createPaymentPayload(version, gateway(requirements)),
    });
  }
  if (canSvm)
    for (const [network, cluster] of SOLANA)
      client.register(
        network,
        new ExactSvmScheme(svmSigner(svm!, cluster), {
          rpcUrl: wallet.rpcUrls?.[cluster],
        }),
      );
  const solanaOf = (network: string) =>
    SOLANA.find(([solana]) => solana === network);
  // Solana pays only in that cluster's USDC; every payment within `terms`.
  const fits = (requirements: PaymentRequirements) => {
    const solana = solanaOf(requirements.network);
    return (
      (!solana || requirements.asset === solana[2]) &&
      within(requirements, terms)
    );
  };
  // Pick among the offers that fit; with none, the check below refuses.
  client.registerPolicy((_, offers) => {
    const fitting = offers.filter(fits);
    return fitting.length ? fitting : offers;
  });
  client.onBeforePaymentCreation(async ({ selectedRequirements }) => {
    if (!fits(selectedRequirements)) {
      const { amount, network, payTo } = selectedRequirements;
      throw new Error(
        `Payment terms changed. Review the amount, network and payee again. (asks ${amount} on ${network} to ${payTo}; allowed at most ${terms.amount})`,
      );
    }
    if (solanaOf(selectedRequirements.network)) return;
    const chainId = paymentChainId(selectedRequirements.network);
    const current =
      typeof evm!.chainId === "function" ? evm!.chainId() : evm!.chainId;
    if (current === chainId) return;
    if (!evm!.switchChain)
      throw new Error(`EVM wallet cannot switch to x402 chain ${chainId}`);
    await evm!.switchChain(chainId);
  });
  return client;
}

/** Each Solana network, its cluster, and the only asset paid on it: USDC. */
const SOLANA = [
  [SOLANA_MAINNET_CAIP2, "solana:mainnet", USDC_MAINNET_ADDRESS],
  [SOLANA_DEVNET_CAIP2, "solana:devnet", USDC_DEVNET_ADDRESS],
] as const;

function within(requirements: PaymentRequirements, terms: PaymentTerms) {
  // EVM addresses compare case-insensitively; Solana keys exactly.
  const evm = requirements.network.startsWith("eip155:");
  const same = (want: string | undefined, got: string) =>
    want === undefined ||
    (evm ? want.toLowerCase() === got.toLowerCase() : want === got);
  return (
    /^\d+$/.test(requirements.amount) &&
    BigInt(requirements.amount) <= BigInt(terms.amount) &&
    same(terms.network, requirements.network) &&
    same(terms.asset, requirements.asset) &&
    same(terms.payTo, requirements.payTo)
  );
}

/**
 * Circle Gateway (`GatewayWalletBatched`) takes the same EIP-3009 signature,
 * but against its GatewayWallet contract and valid for `minValiditySeconds`.
 * The scheme reads only the domain and the window from these two fields.
 */
function gateway(requirements: PaymentRequirements): PaymentRequirements {
  const { extra } = requirements;
  if (
    extra?.name !== "GatewayWalletBatched" ||
    typeof extra.verifyingContract !== "string"
  )
    return requirements;
  return {
    ...requirements,
    asset: extra.verifyingContract,
    maxTimeoutSeconds: Math.max(
      requirements.maxTimeoutSeconds,
      (Number(extra.minValiditySeconds) || 604_800) + 100,
    ),
  };
}

/**
 * `wallet` as the x402 Solana signer: it signs the payment without sending
 * it, and only its signature over the unchanged message is used.
 */
function svmSigner(
  wallet: SvmWallet,
  cluster: SvmCluster,
): TransactionPartialSigner {
  const payer = address(wallet.address);
  return {
    address: payer,
    signTransactions: (transactions) =>
      Promise.all(
        transactions.map(async (transaction) => {
          const reply = await wallet.signTransaction!({
            transactionBase64: getBase64EncodedWireTransaction(transaction),
            cluster,
          });
          const base64 =
            typeof reply === "string" ? reply : reply.signedTransaction;
          let signed;
          try {
            signed = getTransactionDecoder().decode(
              getBase64Encoder().encode(base64 ?? ""),
            );
          } catch {}
          const signature = signed?.signatures[payer];
          if (
            !signature?.some((byte) => byte !== 0) ||
            signed!.messageBytes.length !== transaction.messageBytes.length ||
            signed!.messageBytes.some(
              (byte, i) => byte !== transaction.messageBytes[i],
            )
          )
            throw new Error(
              "The wallet did not sign the payment this client built.",
            );
          return { [payer]: signature };
        }),
      ),
  };
}

function paymentChainId(network: string): number {
  const match = /^eip155:(\d+)$/.exec(network);
  const chainId = match ? Number(match[1]) : Number.NaN;
  if (!Number.isSafeInteger(chainId) || chainId < 1) {
    throw new Error(`Unsupported x402 EVM network: ${network}`);
  }
  return chainId;
}

function paymentResponseHeader(response: Response): string | null {
  return (
    response.headers.get("payment-response") ??
    response.headers.get("x-payment-response")
  );
}

function withInitialResponse(
  initialResponse: Response,
  fetchImpl: typeof globalThis.fetch,
): typeof globalThis.fetch {
  let pendingResponse: Response | undefined = initialResponse;

  return (input, init) => {
    if (pendingResponse) {
      const response = pendingResponse;
      pendingResponse = undefined;
      return Promise.resolve(response);
    }
    return fetchImpl(input, init);
  };
}

/**
 * Pays an x402 challenge and follows a new challenge only when the preceding
 * signed response includes a settlement receipt.
 */
export async function handlePaymentChallenges(
  request: Request,
  initialResponse: Response,
  fetchImpl: typeof globalThis.fetch,
  client: x402Client | x402HTTPClient,
  maxChallenges = MAX_PAYMENT_CHALLENGES,
): Promise<Response> {
  let response = initialResponse;
  let attempts = 0;

  // Account-credit exhaustion is also 402, but is not an x402 challenge.
  while (response.status === 402 && response.headers.has("payment-required")) {
    if (attempts > 0 && paymentResponseHeader(response) === null) {
      return response;
    }
    if (attempts >= maxChallenges || attempts >= MAX_PAYMENT_CHALLENGES) {
      return response;
    }

    response = await wrapFetchWithPayment(
      withInitialResponse(response, fetchImpl),
      client,
    )(request.clone());
    attempts += 1;
  }

  return response;
}

/** Adds bounded sequential x402 settlement to a fetch implementation. */
export function wrapFetchWithPaymentChallenges(
  fetchImpl: typeof globalThis.fetch,
  client: x402Client | x402HTTPClient,
  maxChallenges = MAX_PAYMENT_CHALLENGES,
): typeof globalThis.fetch {
  return async (input, init) => {
    const request = new Request(input, init);
    const response = await fetchImpl(request.clone());
    return handlePaymentChallenges(
      request,
      response,
      fetchImpl,
      client,
      maxChallenges,
    );
  };
}
