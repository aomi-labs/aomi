---
"@aomi-labs/account": minor
"@aomi-labs/cli": major
"@aomi-labs/client": major
"@aomi-labs/react": major
"@aomi-labs/widget": major
---

Rules replace agent-wallet policies, safety modes and on-chain limits. A
wallet's rules say what the agent may spend, take out, borrow or send without
asking: limits everywhere, apps, addresses and one answer for the other apps. A
request outside them asks the owner, who signs it once or raises the limit.

**Breaking (client).** `account.policy` becomes `account.rules` (`get`,
`save`, `preview`, `propose`, `changes`, `catalog`, `getChange`,
`answerChange`) on `/v1/account/wallets/:id/rules`,
`/v1/account/rules/catalog` and `/v1/account/rule-changes/:id`. Policy types,
on-chain enforcement (`enforce`, `AomiPolicySentError`, Swig and MetaMask
steps), a profile's `operating_accounts` and
`onchain_policy_bindings`, `transactionSafety`, `account.guard` and `transactionSafetyMode` on
Pipeline inputs are removed. An address's `operating_address` is deprecated and
never set. Only the signed-in owner approves a change that
gives the agent more: a wallet as the admin, its `signer` and `sign_message`,
and `rules_signature_required` are gone, and an open change's state is
`waiting`. `CommitView.rules` carries the verdict, every reason and the limits a
commit counts toward, in the server's words, and a simulation's `positions` what it did in each app. A review's
safety decision refuses only when it is `blocked`. `AomiPackageChecks.evaluator`
is removed; `signingTrouble` is new.

**Breaking (react).** `AomiRuntimeApi.transactionSafety` is removed.

**Breaking (widget).** Rules are a page of the frame (`{ name: "rules",
wallet? }`) with its own entry in the sidebar; Settings loses Policies and
Safety, and `requestSettingsOpen` no longer opens `policies`. `PolicyChangeCard`
and `PolicyChangePanel` become `RuleChangeCard` and `RuleChangePanel`; rule
changes live at `/rules/:id`. The composer safety menu (`SafetySelect`,
`hideSafety`) and vault rows are removed. To sign lists every reason a request asks and each
limit it counts toward, and offers Sign once or Raise limit. Its buttons say
Sign with the logo of the wallet that signs, and Switch to when another wallet is
active. An agent wallet without gas asks for it before you sign, and an approved
request that was not sent stays there with the reason. When the agent changes a
rule, its answer says so with a link to it.

**Breaking (cli).** `aomi policy` becomes `aomi rules` (`list`, `set`,
`raise`, `remove`, `changes`, `approve`, `decline`); `aomi guard` and `/guard` are
removed. A commit over a rule is signed once, only in a terminal, and the
terminal chat signs with `s`. Reviews say
"Full coverage", "Partial coverage" or "No coverage". `aomi packages` no longer
names a built-in evaluator.

The OAuth scope `account:transaction-safety:read` is removed, and only the
owner's own session changes rules. `aomi login` needs this CLI version.
