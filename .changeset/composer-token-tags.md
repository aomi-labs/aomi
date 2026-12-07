---
"@aomi-labs/client": minor
"@aomi-labs/widget": minor
---

The composer tags tokens with `$`. A `$` at the start of a line or after a
space, followed by a letter (so `$50 of ETH` stays text), opens the picker on
the backend's token search (`/api/tokens/search`, on the chain an `@chain` tag
names): each row shows the token's mark, symbol, short address, chain, market
cap and whether Aomi verifies it (a lookalike says so). A pick lands as a
`$SYMBOL` tag with its chain, and the model hint names its exact chain,
address and tier (`Tokens picked: SHIB = eip155:8453/0x… (listed,
unverified)`); the sent bubble keeps the tag after a reload.

Client: `CapabilityKind` gains `"token"`, `CapabilityHint` and
`CapabilitySelection` gain `tier` and `lookalike`, `TokenTier` is exported,
and `AomiClient.searchTokens()` reads the token search.
