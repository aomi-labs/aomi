---
title: BFF Endpoints
owner: frontend
status: authoritative
area: bff
review_after_days: 30
sources_of_truth:
  - apps/edge/src/portal/routes.ts
  - apps/edge/src/auth/routes.ts
  - apps/edge/src/auth/better-auth.ts
  - apps/edge/src/build/routes.ts
  - apps/edge/src/kernel/config.ts
---

# BFF Endpoints

The Edge Worker serves authentication, account and API routes for the Portal
and Build web surfaces. `packages/account/src/policy.ts` defines the Portal
methods, caller requirements and upstreams. Requests carry a short-lived
internal bearer; the Edge strips public credentials before proxying.

`GET /api/thread/catalog` requires an account and thread and returns
account-specific package cards. `GET /api/agents/resolve` uses the explicit
`Aomi-Agent-Key` header and returns one canonical agent card. Public discovery
uses `/api/public/catalog/{models,packages}`. That read is anonymous and tries
the next backend when one is unreachable, answers a tunnel failure status or
takes longer than 10 seconds.

The public MCP resources are the one Aomi MCP at `/v1/mcp` and a hosted
agent's MCP at `/<publisher>/<name>` on the MCP host (`/v1/mcp/<publisher>/<name>`
on a deployment without one); the retired `/v1/agents/<agent>/mcp`
answers 404. Each MCP transport
requires its own exact OAuth resource grant.

Each environment also has an MCP host (`AGENT_MCP_HOST`: `mcp.aomi.dev`,
`mcp-staging.aomi.dev`, `mcp-rc.aomi.dev`). It serves the one Aomi MCP at `/`
and each agent's MCP at `/<publisher>/<name>`, each with its protected-resource
document, and answers 404 on every other path, `/pipeline` included. On those
MCP paths a GET or HEAD that accepts `text/html`, and not `text/event-stream`,
is a person in a browser: it gets a 302 to the same environment's Portal at
`/?connect=open`, the guide to adding Aomi. A per-agent path opens the same
guide, which gives the general MCP address. Any other GET stays 404. While the
host is set, the portal's `/v1/mcp` paths answer 404. Each resource is its own
audience. The Edge forwards an accepted request to api-server's `/v1/mcp` or
`/v1/mcp/<publisher>/<name>` with the matching portal resource, so the backend
sees no difference. Sign-in, consent and token
refresh stay on the portal host.

Edge sends no analytics event for an MCP or CLI client. Count connections from
`ba_oauth_*` and first use from `payment_runs`.

In Edge logs, filter `better_auth_oauth_endpoint` to `endpoint=/oauth2/token`
and group by `grant`, `resultClass` and `oauthError`. Compare 4xx and 5xx
counts against all attempts separately for `exchange` and `refresh`. These
counts cover all OAuth clients. For `invalid_target`, check the resource URL
against discovery. For `invalid_grant` on refresh, check expiry, revocation
and reuse before prompting reconnection. A 5xx warrants server investigation.

On the one Aomi MCP (`apps/edge/src/portal/mcp.ts`), a request without a
token is forwarded when it is `ping` or a notification, a public tool (`aomi_search`,
`run_code`) or a cap tool (`aomi_read`, `aomi_retrieve`, whose `cap` argument
api-server checks; its 401 becomes the same challenge). Connecting
(`initialize`, `server/discover`, `tools/list`) needs a token of any rung, so a
client offers sign-in when the server is added. Every other call needs an exact-resource OAuth token with
the tool's one rung from `MCP_TOOL_SCOPES`, generated from the contract's
`x-aomi-operations` (`pnpm generate:contracts`). Wallet reads use
`aomi_read` with `{"kind":"wallets"}` and require `aomi:read`, as does REST
`GET /v1/account/wallets`. The `aomi_wallet` tool requires `aomi:act` and an
explicit `action` of `create`, `rename`, `archive` or `policy`. The same scope
covers `aomi_workflow`, `aomi_chat` and `aomi_retrieve`. The `aomi_commit` tool
requires `aomi:execute`. A higher rung satisfies a
lower one, and the Edge forwards the grant's scopes with the lower rungs added.
The Edge reads only the JSON-RPC method and tool name, never tool arguments.
A missing or invalid token gets 401 `error="invalid_token"`; a token without
the tool's rung gets 403 `error="insufficient_scope"` naming only that rung
and retaining `offline_access` if the token already carries it. Discovery
continues to advertise the full ladder and `offline_access`. On the unified
MCP, JSON `tools/list` responses describe each tool's authentication options
in `securitySchemes` and `_meta.securitySchemes`. A successful
`tools/list` therefore cannot verify account access. Inspect the JSON-RPC
result of a wallet read instead. On 401 try refreshing first. On 403 request
consent for the missing scope. An authorized body that is not one JSON-RPC
object (a batch, a scalar, invalid JSON) gets 400 with JSON-RPC error `-32600`.
Agent-locked MCPs keep their
agent scopes and require a token even for discovery. `/api/mcp` and `/api/mcp/direct` are removed, without aliases. REST
accepts either the exact resource OAuth grant or a first-party Better Auth
session; anonymous/Bearer sessions are bounded to the guest ceiling and are
never tokenless requests.

`GET /v1/account/notifications` lists verified private Telegram destinations and
per-workflow overrides for the Portal session. `PATCH` takes one
`workflow_id`, `connection_key` and `level` and returns the updated list.
Settings → Notifications shows the same preferences by workflow or channel.
Missing pairs inherit the official bot's default and are off for other bots.
Explicit Off preserves in-app history and wallet approvals. Third-party bots
receive generic reminders to open Aomi. A stale target returns 409 and the UI
refreshes the list.

`/v1/account/alerts` sets the legacy default for Telegram,
through the environment's official Aomi bot. It needs a Portal session, never an
OAuth token. Settings → Connections → Telegram, Review schedule and the
`/link/telegram` page show it only when the server reports an official bot, and
never in a white-label widget. The widget uses a validated `bot_username` from GET
for the public `https://t.me/<username>?start=alerts` link. The link grants no access.
The nullable `connection_key` identifies the official Telegram bot in Connections even before Start. Its Manage sheet links to the channel in Notifications alongside wallet permissions. Manage keeps the official default and recovery action. Changing the default can affect wallet approvals. Workflow notification settings never change approval rights. The official Connect row is available even before the first bot connects. The Telegram group keeps the alerts control when the server omits the key or the connected bot is absent from the list.
Turning alerts off preserves explicit wallet choices.
Only a link preview with `identity.enable_alerts: true` offers the official
bot's alert defaults. The preview shows effective wallet modes after linking.
Every confirmation, including an ordinary link or alerts set to Off, requires
`identity.atomic_wallet_choices` and sends `link_code`, `enable_alerts` and
`wallet_choices` (only changed modes, otherwise an empty list). Only preview
and cancellation send `code`. A `409 link_choices_changed` response requires
a fresh preview and another explicit confirmation. Existing
Instant permissions remain visible. New Instant grants go through Settings.
Turning alerts off removes the approval default that came with alerts.

Settings → Connections offers ChatGPT and Claude the environment’s root MCP
URL. The client starts OAuth and exchanges the returned code. Portal enables
Allow only after Better Auth verifies the signed request and returns matching
client metadata. Deny stays available during lookup and retry. A general
authorization leaves wallet settings alone unless the user changes one on the
consent page. The signing service defaults new
OAuth clients to Ask and keeps existing modes, including Instant.
For execution access, the consent page reads current agent wallet modes before
enabling Allow. A failed read shows an error and leaves the saved modes in force.
Agent-specific and Ask-only requests wait for wallet settings to load and save
before Portal submits consent. Edge checks the signed request and the account’s
stored client restrictions before issuing a code. A failed write leaves consent
unsubmitted. A saved policy stays in effect if the later handoff fails. A lost consent response requires a new request from the
client. To check a connection without trading, call `aomi_read` with `{"kind":"wallets"}`.
An empty wallet list is valid.

Portal records local User Timing marks for the OAuth request, review,
decision and callback attempt. Edge endpoint logs include duration and
classify token requests as exchange, refresh or other.

An MCP access token holding `aomi:act` or more carries the grant's budget in
`https://aomi.dev/grant_budget` (`mcpGrantBudget`: $20 per UTC day). On
`aomi_retrieve` and `aomi_commit` the Edge sends it to api-server
as `x-aomi-grant-budget-microusd` and `x-aomi-grant-budget-period: day`,
beside the run's own `x-aomi-run-budget-microusd`. Clients cannot send these
headers; they are not on the forwarding allowlist.

On the api host, the Edge forwards the One Aomi HTTP mirror to api-server:
`GET /v1/catalog`, `/v1/catalog/{id}` and `/v1/catalog/{publisher}/{name}`,
`POST /v1/run`, `GET /v1/builds/{bld_id}` and
`POST /v1/builds/{bld_id}/retrieve` and `/commit`. It checks no credential
there; `Authorization` (an account token, `Bearer cap_…` or `Bearer rcap_…`),
`Aomi-Cap` (a review cap sent beside an account token) and
`Payment-Signature` pass through untouched, and any origin may send them. `Payment-Required` and
`Payment-Response` come back. `/.well-known/x402` lists each operation with a
Build price that a `cap` opens, with its Bazaar listing. `pnpm generate:contracts`
writes it, `MCP_TOOL_SCOPES`, the SDK's `ROUTE_SCOPES` and the tool tables in
`skill.md` and `llms.txt` from `x-aomi-operations`; CI fails on drift. There are no Task
routes, Task discovery documents or `/openapi.json` on the api host.

The Edge rate-limits `POST /v1/run` and MCP `run_code` per Cloudflare
location, approximately, before api-server sees them; the keys, limits and
refusal shapes are in
[`apps/edge/src/kernel/run-limit.ts`](../../../../apps/edge/src/kernel/run-limit.ts).

## Project and channel reads

Build's `/api/build/deployments/projects` lists the caller's projects or reads
one owned `projectId`. GitHub installation access is read through
`/api/build/deployments/github-app`.

`/api/build/operate/channels` lists, creates, updates or deletes channels.
Each channel has one `agent` object and one `agentId`; there is no primary-agent
selection. Command-secret and webhook checks are scoped to that channel.
The manager derives project ownership from the signed-in GitHub identity.

## Build release endpoints

`apps/edge/src/build/releases.ts` serves the release API on the Build host.
`/api/build/<path>` is the manager's `/api/<path>`, proxied with the raw body
(at most 10 MB, else `413 too_large`). The caller is a builder API key
(`Authorization: Bearer aomi_key_…`), a CLI bearer or the GitHub session
cookie; the manager receives a five-minute `role: "user"` builder bearer
(`principal_class: "builder"`), never the key. A key needs the route's
capability (else `403 insufficient_scope`) and its bearer carries the key's
capabilities; a session's bearer carries all five.

| Route                                            | Manager                                                   | Key capability    |
| ------------------------------------------------ | --------------------------------------------------------- | ----------------- |
| `POST /api/build/packages/:name/releases`        | `POST /api/packages/:name/releases` (`application/x-tar`) | `package:publish` |
| `GET /api/build/packages/:name/releases`         | `GET /api/packages/:name/releases`                        | none              |
| `POST /api/build/packages/:name/promote`         | `POST /api/packages/:name/promote`                        | `package:promote` |
| `POST /api/build/agents/:name/releases`           | `POST /api/agents/:name/releases`                          | `agent:publish`   |
| `GET /api/build/agents/:name/releases`            | `GET /api/agents/:name/releases`                           | none              |
| `POST /api/build/agents/:name/promote`           | `POST /api/agents/:name/promote`                          | `agent:promote`   |
| `GET /api/build/publishers/me`                   | `GET /api/publishers/me`                                  | none              |
| `GET /api/build/agents/:name`                    | `GET /api/agents/:name`                                   | none              |
| `GET /api/build/packages/:name`                  | `GET /api/packages/:name`                                 | none              |
| `PUT /api/build/packages/:name/secrets/:slot`    | `PUT /api/packages/:name/secrets/:slot`                   | `package:secrets` |
| `DELETE /api/build/packages/:name/secrets/:slot` | `DELETE /api/packages/:name/secrets/:slot`                | `package:secrets` |
| `GET /api/build/tokens`                          | `GET /api/tokens` (live `aomi/tokens` bundle, a tar)      | none              |

The request keeps `content-type`, `x-aomi-source-repo`, `x-aomi-source-commit`
and `if-none-match`; cookies and the caller's `Authorization` are dropped. The
tokens bundle answers with its `ETag` (`"sha256:<digest>"`, `304` on a match),
`Cache-Control: private, max-age=300, must-revalidate` and
`x-aomi-release: aomi/tokens <version>`; `404 no_token_registry` while no
verified release is live.
