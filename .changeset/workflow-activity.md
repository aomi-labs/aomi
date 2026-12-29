---
"@aomi-labs/account": patch
"@aomi-labs/client": major
"@aomi-labs/cli": major
"@aomi-labs/react": patch
"@aomi-labs/widget": patch
---

Identify the parent tool on live task starts and show workflow runs separately from subagents in chat activity.

**Breaking (client, CLI).** A run is checked TypeScript. `program` strings and JSON `plan`s are gone from the run SDK, `/v1/run` and `aomi pipeline run`. Pass `code`, the body of an async function that calls `tools` and returns a value (raw HTTP callers also send `revision: 1`). The catalog's `dsl` guide is now one entry per code helper. `CapabilityHint.ownership`, `CapabilitySelection.ownership`, and `PortfolioWalletInfo.controlled` are removed; signing permissions are no longer inferred from portfolio tags.

```ts
// before
await aomi.run({ program: 'a={"answer":42}\nreturn $a' });
// after
await aomi.run({ code: "return { answer: 42 }" });
```

`aomi pipeline run @file.aomi` becomes `aomi pipeline run @file.ts`.

Render the tools called from code in live and restored traces. `selectTaskRuns` and its types live in `@aomi-labs/client/trace`; `@aomi-labs/react` still exports them.

Share chat tool rows, portfolio marks, grouping and output paging across subagents and instruction and script workflows.

Portfolio tags identify holdings and positions without inferring signing permissions. Linked wallet groups use `walletIds` for account shortcuts and trace labels.

Recover saved wallet reports after a lost response so confirmed transactions don’t prompt another send. After a reload the client asks the wallet about a batch it had accepted, and an expired request the wallet did see no longer says nothing was signed.

Request a fresh signature on manual retry after the server rejects a changed message.

`AomiFrame.Root` takes `page` and `onPageChange`, so a host can put the open page in its URL. They replace `usePortfolioNavigation` from `@aomi-labs/widget/host-composition`.

**Breaking (client).** A `Workflow` is a folder: `files` and the `runs` that start them replace `kind`, `intent`, `body`, `inputs`, `packages` and `digests`. `WorkflowBinding` takes the `run` to start instead of `permission`, and a schedule signs without asking only with an `automatic_signer`, which replaces `wallet`. `condition_packages` and a condition's `packages` are gone.

```ts
// before
await account.saveWorkflow({
  name,
  description,
  kind: "instructions",
  body,
  inputs: [],
});
await account.runWorkflow(id, { version, inputs: {}, permission: "read" });
// after
await account.saveWorkflow({
  name,
  description,
  files: [{ path: "main.md", text: body }],
  runs: [
    {
      name: "main",
      file: "main.md",
      about: "",
      inputs: [],
      packages: [],
      can_trade: false,
    },
  ],
});
await account.runWorkflow(id, { version, run: "main", inputs: {} });
```
