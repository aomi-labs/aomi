---
"@aomi-labs/account": patch
---

Record account analytics events (`signed_up`, `signed_in`, `$create_alias`) for the runtime to send: `@aomi-labs/account/analytics` exposes `collectAccountAnalytics`, `recordAccountAnalytics` and the allowlisted property helpers. Nothing is recorded outside a collection scope.
