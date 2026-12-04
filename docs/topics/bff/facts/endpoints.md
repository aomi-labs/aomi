---
title: BFF Endpoints
owner: frontend
status: authoritative
area: bff
review_after_days: 30
sources_of_truth:
  - apps/edge/src/portal/routes.ts
  - apps/edge/src/auth/routes.ts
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
uses `/api/public/catalog/{models,packages}`.

The public MCP resources are the one Aomi MCP at `/v1/mcp` and a hosted
agent's MCP at `/<publisher>/<name>` on the MCP host (`/v1/mcp/<publisher>/<name>`
on a deployment without one); the retired `/v1/agents/<agent>/mcp`
answers 404. Each MCP transport
requires its own exact OAuth resource grant.

Each environment also has an MCP host (`AGENT_MCP_HOST`: `mcp.aomi.dev`,
`mcp-staging.aomi.dev`, `mcp-rc.aomi.dev`). It serves the one Aomi MCP at `/`
and each agent's MCP at `/<publisher>/<name>`, each with its protected-resource
document, and answers 404 on every other path, `/pipeline` included. While the
host is set, the portal's `/v1/mcp` paths answer 404. Each resource is its own
audience. The Edge forwards an accepted request to api-server's `/v1/mcp` or
`/v1/mcp/<publisher>/<name>` with the matching portal resource, so the backend
sees no difference. Sign-in, consent and token
refresh stay on the portal host.

On the one Aomi MCP (`apps/edge/src/portal/mcp.ts`), a request without a
token is forwarded when it is `initialize`, `ping`, `tools/list`,
`server/discover` or a notification, a public tool (`aomi_search`,
`aomi_run`) or a cap tool (`aomi_read`, `aomi_retrieve`, whose `cap` argument
api-server checks). Every other call needs an exact-resource OAuth token with
`mcp` plus the tool's one scope from `MCP_TOOL_SCOPES`, the eight-tool table
api-server's `tool_access` mirrors: `aomi_read` and `aomi_wallet` need
`aomi:read`; `aomi_wallet_set`, `aomi_chat` and `aomi_retrieve` need
`aomi:act`; `aomi_commit` needs `aomi:execute`. A higher rung satisfies a
lower one, and the Edge forwards the grant's scopes with the lower rungs added.
The Edge reads only the JSON-RPC method and tool name, never tool arguments.
A missing or invalid token gets 401 `error="invalid_token"`; a token without
the tool's scope gets 403 `error="insufficient_scope"` naming every MCP scope,
before api-server is called. Agent-locked MCPs keep their
agent scopes and require a token even for discovery. `/api/mcp` and `/api/mcp/direct` are removed, without aliases. REST
accepts either the exact resource OAuth grant or a first-party Better Auth
session; anonymous/Bearer sessions are bounded to the guest ceiling and are
never tokenless requests.

On the api host, the Edge forwards the One Aomi HTTP mirror to api-server:
`GET /v1/catalog`, `/v1/catalog/dsl` and `/v1/catalog/{publisher}/{name}`,
`POST /v1/run`, `GET /v1/builds/{bld_id}` and
`POST /v1/builds/{bld_id}/retrieve` and `/commit`. It checks no credential
there; `Authorization` (an account token or `Bearer cap_…`) and
`Payment-Signature` pass through untouched, and `Payment-Required` and
`Payment-Response` come back. `/.well-known/x402` lists
`POST /v1/builds/{id}/retrieve` as the paid resource. There are no Task
routes, Task discovery documents or `/openapi.json` on the api host.

The Edge admits runs fleet-wide before api-server sees them
(`apps/edge/src/kernel/run-limit.ts`): `POST /v1/run` on the mirror and an MCP
`tools/call` of `aomi_run`. Two Workers Rate Limiting bindings count them:
`RUN_LIMIT_ANONYMOUS` allows 10 runs a minute per `CF-Connecting-IP`, and
`RUN_LIMIT_SIGNED_IN` allows 20 a minute per signed-in caller. On MCP that is
the verified account subject; on the mirror, where the Edge verifies nothing,
it is the SHA-256 of the `cap_…` or of the account token. Keys are prefixed with
`EDGE_TOPOLOGY`. A refusal is 429 with `Retry-After: 60`: the mirror answers
`{code:"rate_limited", reason, fix, retryable:true, next:[]}`, and MCP answers
api-server's JSON-RPC tool error (`isError: true`, the same envelope in
`structuredContent`). Without a binding (`wrangler dev --env dev`, tests) every
run is admitted and the Edge logs `edge.run_limit.unbound` once. api-server's
per-process limiter stays as a per-box load guard.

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

The request keeps `content-type`, `x-aomi-source-repo` and
`x-aomi-source-commit`; cookies and the caller's `Authorization` are dropped.
