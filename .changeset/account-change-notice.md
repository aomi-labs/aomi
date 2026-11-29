---
"@aomi-labs/client": patch
"@aomi-labs/widget": patch
---

A commit view carries `account_change` (`delegate`, `from`) when an agent wallet's operation also points the wallet's own account at new code (EIP-7702). The approval card and the sign page show it as a warning above the review: the wallet becomes a smart account running that contract, or moves from its old contract to the new one. `TransactionReview` takes `notices` for warnings the commit itself carries.
