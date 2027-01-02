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
  - apps/landing/src/features/build-review/build-review-api.ts
  - apps/portal/package.json
---

# Agent Surfaces

The app surfaces in `apps/` are the main product and validation targets for package changes.

## Main Surfaces

- `apps/landing` is the primary marketing and docs surface, and the root `dev` workflow points at it.
- `apps/portal` is the chat portal: TanStack Start pages only, with its own lint, type-check, and test commands. Its server routes live in `apps/edge`.
- `apps/build` is the Aomi Build control plane (TanStack Start).
- `apps/edge` is the Cloudflare Worker that serves auth, account, the proxy and the Build BFF.

Build initially opens `/new` on the [Savings Vault starter](https://github.com/aomi-labs/example/tree/main/extend). Forking opens GitHub and reveals setup instructions. The Package and Agent tabs retain drafts while switching tabs. The selected tab and the publisher’s Package inputs survive reloads in the same browser tab through session storage. Publishing clears the saved inputs. Restored source requires a fresh build before publishing. New with CLI shows the install command and task-specific commands.

Build and the Chat Library show family-wide support with a family icon and “All EVM chains” or “All Solana chains”. Library network filters include packages declaring the selected chain’s family. The Build agent page shows the resolved chains. Lists of networks in Chat, the Library, Workflows and Build show main networks only (`mainNetworks` in `packages/widget/src/controls/network-metadata.ts`), unless there are no others. A testnet still shows where it is in use, such as a transaction or a saved choice, and when searched for with `@`.

Build lists each live agent’s required packages first, followed by its optional defaults in published order. The pinned config supplies membership, and the publisher inventory and public catalog supply package names and logos. The agent page lists them as Library rows (the widget's shared `PackageSummary`) in a searchable list that scrolls in place, with an All / Always on / Optional filter.

Every live agent has its own page in Chat, `/agent/<publisher>/<name>` (`apps/portal/src/routes/_app.agent.$publisher.$name.{-$thread}.tsx`), and Open chat in Build links there. Build's agent and package pages have a Try it tab (`apps/build/src/features/try`) with the same chat, on Build's own origin and with no iframe: the Edge serves the account and chat routes on Build's host (`apps/edge/src/build/account.ts`), and the person signs in to Aomi. Their account pays for the turns, as in Chat, unless the agent's `model_cost` is `builder`. An agent for a `partner` audience has neither the tab nor the link, since it admits only its partner's own people. An agent is tried itself; a package is tried in `aomi/main`, turned on and tagged in the message box. A chat locked to an agent shows that agent's logo, or the round mark of its id, in the composer.

A package's page in Build previews its live release's token names and icons to its owner before Aomi has verified it. Chats take them from verified releases only. Archiving a package or agent stops it without deleting its releases, and Sites sets the origins that may embed an agent without a release.

Build has two shared layouts. Every list that can grow sits in `ListPanel` (`apps/build/src/components/control-plane/list-panel.tsx`): a search, an optional filter, and rows in a scroll area of fixed maximum height, so a page does not grow with its row count. Label and value rows (Chains, Wallet rules, Reach, Voice) use the widget's `DetailRow`, the row of Chat's Settings, with the value at the row end. A section's longer explanation sits behind its header's (?) as in Chat.

## Public discovery

Landing's public homepage serves its description and canonical URL in the
initial HTML. Published articles declare the canonical path from their catalog.
The Landing sitemap lists published article URLs, public guide and example paths;
it excludes noindexed blog/research/contact index pages and redirects from
example/playground index routes. It omits unverified last-modified dates.
The Portal is an application rather than a search landing surface: its root
metadata declares `noindex, nofollow` for rendered Portal pages. This is a crawler directive, not access control; authorization and
per-visitor cache behavior remain unchanged.

## Agent transaction guide

Landing serves the HTTP transaction guide at `/skill.md` and `/skill`.
`/skill.md`, `/agents.md` and `/llms.txt` (`server/agent-file.ts`) name the API at `NEXT_PUBLIC_BACKEND_URL` and the MCP host beside it (`api-staging` gives `mcp-staging`). That variable is the environment's public API that the release sets in Landing's page Worker config. A hosted build without it fails. Links to `aomi.dev` pages stay on production, and `/llms-full.txt` keeps production hosts. The guide is HTTP first: it ends with the MCP address, its sign-in and `aomi_chat`, and gives no per-app or CLI install steps.

## Build review page

Landing serves `aomi.dev/b/<bld_id>#rcap_…` (`apps/landing/src/features/build-review`). The `rcap_` cap is a bearer for one Build; the page also accepts an older link's run-wide `cap_`. It stays in the URL fragment, which browsers never send to a server; the page reads it in the browser only, then removes it from the address bar with `history.replaceState`, sends it only as `Authorization: Bearer` to the API at `NEXT_PUBLIC_BACKEND_URL`, and never logs it. Analytics does not load on `/b/*`. The page reads `GET /v1/builds/{id}` and long-polls with `wait_ms` while the Build is `ready` or `purchased`. An anonymous visitor can review the Build before connecting a wallet. The page consumes the wallet kit bridge, while Wagmi stays inside the wallet runtime. It shows the chain, each transaction summary, the Build-level effects and fees, the USDC price, the policy verdict, the expiry and the state. When the preview names a `sender`, the page shows it and refuses to pay while a different wallet is connected, offering the wallet picker instead. Pay and sign connects the person's own wallet through Landing's wallet kit, then calls `POST /v1/builds/{id}/retrieve {digest}`. On a 402 x402 challenge, the page pays through `createWidgetX402Client`, which is `createPaymentClient` from `@aomi-labs/client` over the connected wallets: the EVM wallet signs the USDC authorization, and the Solana wallet signs the x402 `exact` USDC transfer without sending it, after the client checks that the wallet returned the same message. The page's terms refuse any amount above the price it shows, and for a Solana Build any challenge off the preview's `network`, so a devnet payment never pays for a mainnet Build. Solana pays only in that cluster's USDC. The request is then retried with `PAYMENT-SIGNATURE`. The page then sends each unsigned transaction in order: EVM `{to, value, data}` through the wallet kit, waiting for each receipt, and Solana `{transaction}` (base64) through the Solana wallet. The hashes it sent are kept per Build and digest in local storage, so a retry never sends a transaction twice. A free or already paid Build skips the payment. Errors show the API's `{code, reason, fix}`. When the preview's `signer` has `custody: aomi`, the page offers no wallet and no payment. With an `rcap_` link it shows the `aomi_commit {build, digest, review}` request, with a copy button, for an agent connected to Aomi MCP as the account that holds the wallet. The backend claims the Build only for that account.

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
