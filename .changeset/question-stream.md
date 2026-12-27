---
"@aomi-labs/client": patch
---

Keep listening for late explanations when a chat request returns a question
immediately. A pending question can keep a stream open after `sendAsync`
returns. Close the session when you are done listening. Signing requests
still pause the stream.
