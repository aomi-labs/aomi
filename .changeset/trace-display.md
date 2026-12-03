---
"@aomi-labs/client": patch
"@aomi-labs/cli": patch
"@aomi-labs/widget": patch
---

The trace shows the host's `display`. Tool parts (`TraceToolPart.display`) and
`ToolStep.display` carry it, and `Display` / `DisplayChip` are exported.
`@aomi-labs/client/trace` keeps turn assembly only: `decode`,
`interpretContextStep` (now `contextDisplay`), `interpretReadOutput`,
`unwrapToolStep`, `messageChainId`, `packageOf`, `STAGED_ACTION_ICON_REGISTRY`
and the `InterpretedToolStep` / `ToolChip` / `TraceIcon` types are gone, and
`Turn.steps()` / `Thread.history()` take no decoder. The CLI prints each step's
host title and chips (`--json`: `icon` is the host's icon key). The widget
renders display as given: titles, typed chips with monochrome token logos,
burst lines joined from phrases, a Result chip on the folded line and group
rows inside the dropdown; sidebar cards take their icon and heading from
`CommitView.display`. `PackageMark` takes a `fallback` icon.
