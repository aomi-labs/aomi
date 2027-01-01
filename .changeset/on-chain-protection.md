---
"@aomi-labs/client": patch
"@aomi-labs/account": patch
"@aomi-labs/cli": patch
"@aomi-labs/widget": patch
---

On-chain protection for agent wallets: a chain can check the wallet's rules
itself, and the owner's own wallet signs what it doesn't run.

- `aomi.account.protection` reads it, and prepares and submits each signature. A
  commit with `owner_sign` takes `prepareCommit` and `submitCommit`.
- The widget sets it up, asks for one signature after another, and says on the
  Rules page who checks each rule. A trade the chain leaves to the owner, and
  Send from a protected chain, are signed with the owner's wallet.
- `aomi rules` names the protected chains and who checks each line, and
  `aomi rules protection` prints the page to sign on. It never signs
  one: `aomi tx approve` prints the page for a trade only the owner's wallet signs.
- `commitReason` says in a sentence why a commit was not sent. The card, History
  and `aomi tx` name it, and a trade that runs by itself says "Trying again"
  while the server does.
- The owner saves a recovery file, `AomiProtection.recovery`, with which the
  page outside Aomi finds the wallet.
- The Rules page and `aomi rules` name a chain that can't be read, and the chain
  that has less left than Aomi counts.
- A card lists the apps a trade uses and the limits a chain counts itself.
