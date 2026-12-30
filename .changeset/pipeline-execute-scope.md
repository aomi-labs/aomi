---
"@aomi-labs/account": patch
"@aomi-labs/client": patch
---

Every POST under `/v1/pipeline` (build, stage, simulate, commit, operations and
commit continuations) now asks for `aomi:execute`, the scope the backend
requires. Reading a commit still needs `aomi:read`. A client that signed in with
only `aomi:act` must sign in again with `aomi:execute`. Signed-in portal and CLI
sessions may call these routes. Guest and embedded widget sessions stay refused.
