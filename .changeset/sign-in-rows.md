---
"@aomi-labs/widget": patch
---

A host's sign-in option can name its `provider` and one `method`. "Continue with Google" then goes straight to Google and comes back to the same page, and "Continue with email" opens Privy on email alone. `connectSocial` takes the method as an optional second argument. Options without them, and every embed, behave as before. Hosts that compose the frame can reuse the same login and session check through `loadPrivyLogin` and `exchangeProviderSession`.
