---
"@aomi-labs/client": minor
"@aomi-labs/widget": patch
"@aomi-labs/cli": patch
---

Keep rejected script drafts out of the working trace, including live retries and CLI output. Real execution failures and discarded transactions stay visible. Custom renderers can use `isRejectedDraft` from `@aomi-labs/client/trace`. The SDK still returns the raw steps.
