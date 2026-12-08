---
"@aomi-labs/client": minor
"@aomi-labs/widget": minor
---

One x402 payer for both chains: `createPaymentClient({ evm, svm, rpcUrls }, terms)`.
It pays EVM through `@x402/evm`'s `exact` scheme, both plain EIP-3009 and the
Circle Gateway (`GatewayWalletBatched`) entry, and Solana through `@x402/svm`'s
`exact` scheme on mainnet and devnet, in USDC only. A Solana wallet signs the payment without
sending it, and only its signature over the unchanged message is used.
`terms` (`amount` as the most one payment may take in atomic units, plus
optional `network`, `asset` and `payTo`) refuses any other challenge before a
wallet is asked. `new Aomi({ signer })` now pays from a Solana signer too.

`@x402/*` is pinned to 2.25. Its default spend controls (a $1 cap and a
default-asset filter) are off; `terms` is the cap.

Migration: `createEvmPaymentClient(wallet, { amountMicrousd, network, asset, recipient })`
is now `createPaymentClient({ evm: wallet }, { amount: String(amountMicrousd), network, asset, payTo: recipient })`.
The widget's `createWidgetX402Client` takes the same `PaymentTerms` and also pays
from the connected Solana wallet.
