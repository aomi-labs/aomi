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
agent's MCP at `/v1/agents/<publisher%2Fname>/mcp`; the retired
`/v1/agent/mcp` and `/v1/pipeline/mcp` answer 404. Each MCP transport
requires its own exact OAuth resource grant.

Each environment also has an MCP host (`AGENT_MCP_HOST`: `mcp.aomi.dev`,
`mcp-staging.aomi.dev`, `mcp-rc.aomi.dev`). It serves the one Aomi MCP at `/`
with its protected-resource document and answers 404 on every other path,
`/pipeline` included. Its resource is a separate audience: a token for
`https://mcp.aomi.dev/` is refused at `/v1/mcp` and the reverse. The Edge
forwards an accepted request to api-server's `/v1/mcp` with the portal
resource, so the backend sees no difference. Sign-in, consent and token
refresh stay on the portal host.

On the one Aomi MCP (`apps/edge/src/portal/mcp.ts`), `initialize`, `ping`,
`tools/list`, `server/discover`, notifications and the catalog tools
(`aomi_search`, `aomi_describe`) are forwarded without a token. Every other
call needs an exact-resource OAuth token with `mcp` plus the tool's scope from
`MCP_TOOL_SCOPES` (`aomi:read` or `aomi:write`, mirroring api-server's
`tool_access`). A missing or invalid token gets 401 `error="invalid_token"`; a
token without the tool's scope gets 403 `error="insufficient_scope"` naming
every MCP scope, before api-server is called. Agent-locked MCPs keep their
agent scopes and require a token even for discovery. `/api/mcp` and `/api/mcp/direct` are removed, without aliases. REST
accepts either the exact resource OAuth grant or a first-party Better Auth
session; anonymous/Bearer sessions are bounded to the guest ceiling and are
never tokenless requests.

Where the Worker binds the `MCP_BUILDS` R2 bucket and the
`EDGE_BUILD_HANDLE_SECRET` secret (rc and production; both or neither), a
signed Build in an MCP tool result is stored at `working/<handle>` and the
client receives the handle `b_<hmac>`: an HMAC-SHA256 of the caller's account
and the Build digest. `EDGE_BUILD_HANDLE_SECRET` is a versioned key ring in the
`BETTER_AUTH_SECRET` format, `2:<new>,1:<old>` (a bare value is one key), each
key at least 32 characters. New handles are signed with the newest key; a
handle carries no key id, so it is looked up under every listed key. To rotate,
prepend the new key and drop the old one after a day, when `working/` has
expired. A tool call whose `build` argument is a handle gets the
stored Build back before api-server sees it; a handle of another account, an
unknown or malformed one answers `build_not_found`, and an expired Build
`build_expired`, as tool errors. The bucket expires `working/` after a day;
the Edge never touches `frozen/`. Without the binding, signed Builds pass
through unchanged.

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
