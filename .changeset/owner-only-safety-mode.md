---
"@aomi-labs/account": minor
"@aomi-labs/cli": major
"@aomi-labs/client": major
"@aomi-labs/react": major
"@aomi-labs/widget": major
---

Rules replace agent-wallet policies, safety modes and on-chain limits. A
wallet's rules say what the agent may spend, take out, borrow or send without
asking; a request outside them asks the owner, who approves it once or allows
it.

**Breaking (client).** `account.policy` becomes `account.rules` (`get`,
`change`, `revise`, `save`, `remove`, `history`, `catalog`, `getChange`,
`approveChange`, `declineChange`) on `/v1/account/agent-wallets/:id/rules`,
`/v1/account/rules/catalog` and `/v1/account/rule-changes/:id`. Policy types,
on-chain enforcement (`enforce`, `AomiPolicySentError`, Swig and MetaMask
steps), an address's `operating_address`, a profile's `operating_accounts` and
`onchain_policy_bindings`, `transactionSafety`, `account.guard` and `transactionSafetyMode` on
Pipeline inputs are removed. Only the signed-in owner approves a change that
gives the agent more: a wallet as the admin, its `signer` and `sign_message`,
and `rules_signature_required` are gone, and an open change's state is
`awaiting_owner`. `CommitView.rules` carries a commit's asks and
limits, and a simulation's `positions` what it did in each app. A review's
safety decision refuses only when it is `blocked`.

**Breaking (react).** `AomiRuntimeApi.transactionSafety` is removed.

**Breaking (widget).** Settings has one Rules tab (`settings=rules`) in place
of Policies and Safety. `PolicyChangeCard`, `PolicyChangePanel` and
`PolicyFocus` become `RuleChangeCard`, `RuleChangePanel` and `RuleFocus`; rule
changes live at `/rules/:id`. The composer safety menu (`SafetySelect`,
`hideSafety`) and vault rows are removed. To sign shows "Checks passed ·
Within rules" or what the request asks, with Approve once and a button that
saves the rule the ask allows.

**Breaking (cli).** `aomi policy` becomes `aomi rules` (`list`, `add`,
`remove`, `history`, `approve`, `decline`); `aomi guard` and `/guard` are
removed. A commit over a rule is approved once, only in a terminal.

The OAuth scope `account:transaction-safety:read` is removed, and only the
owner's own session changes rules. `aomi login` needs this CLI version.
