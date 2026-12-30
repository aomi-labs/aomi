---
"@aomi-labs/client": patch
"@aomi-labs/react": patch
"@aomi-labs/widget": patch
---

Guests can explore a story, answer a question and see a short result with
supporting evidence. The client preserves that result when reopening a thread.
An explicit account check can continue once after sign-in. Ordinary sign-in
sends nothing.

The client trace entry point now exports `plainReplyLabels` and `ReplyFacts`
to resolve token labels from tool results in the same reply.
