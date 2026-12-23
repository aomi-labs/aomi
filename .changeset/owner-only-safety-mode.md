---
"@aomi-labs/account": minor
"@aomi-labs/cli": minor
"@aomi-labs/client": major
---

The owner's saved guard policy decides every transaction, and only the owner
changes it.

**Breaking (client).** `transactionSafetyMode` is removed from Pipeline inputs,
options and Builds.

Only a Portal session or a key-signed CLI session changes the policy. The OAuth
scope `account:transaction-safety:write` is removed: an `aomi login` grant or
another OAuth client still reads the policy, and is told to change it on Aomi.
`aomi login` needs this CLI version, since older ones ask for the removed scope.
