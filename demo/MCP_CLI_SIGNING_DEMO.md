# MCP to CLI external-signing demo

Use the staging MCP and CLI with the same account to review a 1 wei Base
self-transfer. Use a dedicated test wallet and record only public addresses,
IDs and receipts. The local signer retains the key throughout.

## Connect the MCP client

```sh
codex mcp add aomi-staging --url https://mcp-staging.aomi.dev/
```

Call `aomi_search` with a query to verify discovery. The first account
operation opens the browser for authorization. Complete consent for the test
account. Other MCP clients use the same HTTPS endpoint.

## Prepare the transfer

Call `aomi_chat` with a fresh `client_request_id` and the following message,
substituting the test wallet address.

> On Base (8453), prepare a transfer of exactly 1 wei from my test wallet to
> the same address. Stop for my external signature.

Record the returned turn and session IDs. Use `aomi_wait` with the turn ID
and `aomi_read` for its output. Retain the resulting Commit ID for the CLI.

## Review and sign the same Commit

Install the CLI and select staging in an isolated state directory. Sign in
with the same account as the MCP client.

```sh
npm install --global @aomi-labs/cli
export AOMI_STATE_DIR="$(mktemp -d)"
aomi config set-backend https://staging.aomi.chat
aomi login
aomi whoami
aomi tx review "$COMMIT_ID" --json
```

Verify the signer, recipient, Base chain ID, 1 wei transfer value, fees and
successful simulation in the review. Stop on a mismatch. With the designated
local test signer configured and the transfer approved, sign the reviewed ID.

```sh
aomi tx sign "$COMMIT_ID"
aomi tx review "$COMMIT_ID" --json
```

Use `aomi_wait` with the Commit ID and `until: "confirmed"`. Compare the
resulting hash with the CLI review and inspect its Base receipt. Record the
same Commit ID, successful receipt, sender, recipient, chain and transfer
value. If submission is pending, reconcile that Commit before retrying.
