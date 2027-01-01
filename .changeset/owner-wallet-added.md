---
"@aomi-labs/widget": patch
---

- "Add a wallet" in an owner menu lists only wallets of that network family, and
  the wallet that is added becomes the owner at once. `openAddWallet` takes the
  family, and `onAdded` for the wallet that very sheet added.
- A Solana wallet that can't sign the larger transactions says in plain words
  that the trade is too large for it.
