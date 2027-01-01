---
"@aomi-labs/client": patch
"@aomi-labs/cli": patch
"@aomi-labs/widget": patch
---

- A trade whose network fee nobody knows yet says so and names no amount. When
  the fee went up while the card was open, the card says that, and a signature
  made for the lower fee is not used.
- `CommitRules.loans` is what a trade borrows and pays back at once. The card and
  `aomi tx review` show it, away from the limits.
- `CommitRules.moves` is what such a trade comes to. The card starts with it, and
  "Every step" has the rest. Without it every step shows as before.
- `withdrawAgentWallet` returns `stays`, the prepaid network fee that "max" can't
  move, and the send says it.
- A trade that waits to be sent says "Trying again" with its reason. The step in
  the chat says the same as the panel: no "To sign" for a trade nobody has to
  sign, and "Not sent" for one that never went out.
- A trade that Aomi refused before it had a card says "Not prepared" and why. It
  no longer blames the wallet.
- A step in the chat no longer names a wallet by its internal id.
- The steps inside a flash loan no longer stand as "Not sent" above the trade that
  sent them.
- A trade that was not sent shows no balance changes.
- A limit's line in the setup names only chains that have the token, and the step
  that proposes a rule is called "Suggested a rule".
- "Switch to Phantom" names the account.
- `prepareCommit` can say that the Solana wallet signs v1 transactions.
