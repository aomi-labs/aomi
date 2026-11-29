---
"@aomi-labs/widget": patch
---

`preloadCommitSignPanel()` (host composition) starts loading `CommitSignPanel` and its Approve step before the commit arrives. The Portal's `/sign/:ref` page calls it and reads the commit while the session restores, so the review shows about half a second sooner.
