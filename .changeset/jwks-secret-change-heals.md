---
"@aomi-labs/account": patch
---

A JWKS key the current Better Auth secret can't decrypt now counts as expired, so token minting rolls to a fresh key after a secret change instead of failing with an empty 500.
