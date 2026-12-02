---
title: Agent Surfaces
owner: frontend
status: authoritative
area: apps
review_after_days: 30
sources_of_truth:
  - package.json
  - apps/build/package.json
  - apps/edge/package.json
  - apps/landing/package.json
  - apps/portal/package.json
---

# Agent Surfaces

The app surfaces in `apps/` are the main product and validation targets for package changes.

## Main Surfaces

- `apps/landing` is the primary marketing and docs surface, and the root `dev` workflow points at it.
- `apps/portal` is the chat portal: TanStack Start pages only, with its own lint, type-check, and test commands. Its server routes live in `apps/edge`.
- `apps/build` is the Aomi Build control plane (TanStack Start).
- `apps/edge` is the Cloudflare Worker that serves auth, account, the proxy and the Build BFF.

Build and the Chat Library show family-wide support with a family icon and “All EVM chains” or “All Solana chains”. Library network filters include packages declaring the selected chain’s family. The Build agent page shows the resolved chains.

Build lists each live agent’s required packages first, followed by its optional defaults in published order. The pinned config supplies membership, and the publisher inventory and public catalog supply package names and logos. The agent page lists them as Library rows (the widget's shared `PackageSummary`) in a searchable list that scrolls in place, with an All / Always on / Optional filter.

Build has two shared layouts. Every list that can grow sits in `ListPanel` (`apps/build/src/components/control-plane/list-panel.tsx`): a search, an optional filter, and rows in a scroll area of fixed maximum height, so a page does not grow with its row count. Label and value rows (Chains, Wallet rules, Reach, Voice) use the widget's `DetailRow`, the row of Chat's Settings, with the value at the row end. A section's longer explanation sits behind its header's (?) as in Chat.

## Common Workflows

- `pnpm --filter landing dev` runs the main demo app.
- `pnpm run dev:landing:live` watches the shared library while serving the landing app.
- `pnpm run check:apps` is the cross-app validation path wired at the root package level.

## Operational Notes

- These app surfaces depend on workspace packages instead of published versions.
- Changes in `packages/react`, `packages/client`, or `packages/widget`
  should generally be checked in at least one app surface before release.

## Related Topics

- [development/facts/workspace.md](../../development/facts/workspace.md)
- [apps/facts/widget-frame.md](../../apps/facts/widget-frame.md)
