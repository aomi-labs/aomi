---
"@aomi-labs/client": minor
"@aomi-labs/widget": minor
---

The composer tags tokens with `$`. A `$` at the start of a line or after a
space (a digit after it, as in `$50 of ETH`, stays text) opens the picker on
the backend's token search (`/api/tokens/search`), which lists Aomi's
registry, one row per asset; a bare `$` lists its top assets. Each row shows
the token's mark, symbol and name, and the logos of the chains it is deployed
on (three, then `+N`). With an `@chain` tag the search is scoped to that chain
and the row shows its chain chip and short address instead. A pick lands as a
`$SYMBOL` tag (with the chain's mark when a chain was tagged), and the model
hint names its deployments (`Tokens picked: USDC (Aomi registry) =
eip155:8453/0x…, solana:mainnet-beta/EPjF…`); the sent bubble keeps the tag
after a reload.

Client: `CapabilityKind` gains `"token"`, `CapabilityHint` and
`CapabilitySelection` gain `deployments`, and `AomiClient.searchTokens()`
reads the token search.
