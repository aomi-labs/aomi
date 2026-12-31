---
"@aomi-labs/widget": patch
---

Signing with a server-side Privy embedded wallet no longer fails with "Buffer is not defined" in browsers. The Privy provider now sets it from the `buffer` package when the page has none.
