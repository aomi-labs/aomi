import type { WalletEip712Payload } from "@aomi-labs/client";
import { createPaymentClient, type PaymentTerms } from "@aomi-labs/client";
import type { AomiWalletKit } from "./types";

/**
 * The connected wallets as one x402 payer; undefined when neither can sign.
 * It pays at most `terms`, 1 USDC per challenge unless the host says more.
 */
export function createWidgetX402Client(
  wallet: Pick<
    AomiWalletKit,
    | "identity"
    | "signTypedData"
    | "switchChain"
    | "signSolanaTransaction"
    | "supportedNetworks"
  >,
  terms: PaymentTerms = { amount: "1000000" },
): ReturnType<typeof createPaymentClient> {
  const { address, svmAddress, chainId } = wallet.identity;
  const { signTypedData, signSolanaTransaction } = wallet;
  // A picked agent wallet offers no signTypedData: it never pays from here.
  return createPaymentClient(
    {
      evm:
        address && signTypedData
          ? {
              address,
              chainId,
              signTypedData: async ({ typedData }) =>
                (
                  await signTypedData({
                    typed_data: typedData as WalletEip712Payload["typed_data"],
                  })
                ).signature,
              switchChain: wallet.switchChain,
            }
          : undefined,
      svm:
        svmAddress && signSolanaTransaction
          ? {
              address: svmAddress,
              signTransaction: async ({ transactionBase64, cluster }) =>
                (
                  await signSolanaTransaction({
                    unsignedTx: transactionBase64,
                    cluster,
                    description: "Pay in USDC",
                  })
                ).signedTx,
            }
          : undefined,
      rpcUrls: Object.fromEntries(
        (wallet.supportedNetworks?.solana ?? []).map((network) => [
          network.cluster,
          network.rpcHttpUrl,
        ]),
      ),
    },
    terms,
  );
}
