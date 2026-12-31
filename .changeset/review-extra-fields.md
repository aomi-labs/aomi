---
"@aomi-labs/client": patch
---

`commit.review` no longer comes back empty when the stored review carries a field the contract does not name, such as the provider quote sealed into a swap or bridge. The run page and the sign page could not show or approve those requests.
