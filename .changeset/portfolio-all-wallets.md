---
"@aomi-labs/client": patch
"@aomi-labs/cli": patch
"@aomi-labs/widget": patch
---

The portfolio covers every wallet on the account. `getPortfolio`,
`pollPortfolio` and `getPortfolioTokens` take any number of wallets and split
the requests themselves; before, the widget dropped addresses after the tenth.
