---
"@aomi-labs/client": minor
"@aomi-labs/widget": patch
"@aomi-labs/cli": patch
---

Never show a script as a step of its own. The trace, workflow runs and the CLI list the tools it called, and say when prepared transactions were discarded. `turn.steps()` now yields the tools a script called, before the script itself. Custom renderers can use `scriptDisplay` from `@aomi-labs/client/trace`.
