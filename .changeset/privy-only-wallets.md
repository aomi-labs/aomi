---
"@aomi-labs/widget": major
"@aomi-labs/account": patch
"@aomi-labs/client": major
---

Breaking: Para is removed. `paraAuth`, `ParaAuthOptions`, the
`@aomi-labs/widget/providers/para` entry, the `providers.para` option and the
`@getpara/*` peer dependencies are gone, with no alias. Use `privyAuth({ appId })`
or browser wallets, which need no provider.

Direct callers of `createProviderCredentialAdapter` must provide the public
`instanceId` for the login app. Wait for the SDK's stable subject before
requesting a session. The client scopes sessions to the provider, environment,
app and subject and sends the expected app and subject for verification.

`@aomi-labs/account` accepts no Para credential. Para rows already stored sign
nobody in. Agent keys detached from an archived wallet are listed nowhere, and
cannot be unlinked. The widget does not show an archived agent wallet that has
no key, because it cannot be restored. Other archived wallets keep Restore.
