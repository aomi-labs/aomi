---
"@aomi-labs/client": patch
"@aomi-labs/widget": patch
---

A reply's plan cards show tokens the answer names by tool reference, and cut an
estimate marked `~` to fit. An exact amount is never cut to fit. A choice made after
"Help me decide" is sent alone. `@aomi-labs/client/trace` exports `planRows` and
`plainReplyLabels`.
