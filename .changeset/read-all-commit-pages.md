---
"@aomi-labs/cli": patch
"@aomi-labs/client": patch
---

`aomi tx` and a turn that hands off for signing now include every waiting commit when the server sends them over several pages. `openSession()` resolves once all pages are read, and stops when its `signal` aborts. A hand-off whose remaining pages never come rejects with `commits_incomplete`.
