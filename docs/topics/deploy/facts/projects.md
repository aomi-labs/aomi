# Projects, packages, agents and channels

The manager owns Projects and their GitHub repository association. Build's
Edge routes resolve the caller before forwarding manager requests. The
server-side client is `@aomi-labs/internal`; its input and response contracts
come from `@aomi-labs/deploy`.

A package is an immutable WASI component release plus its manifest and slots.
An agent config selects package releases and chains. Publishing creates a
numbered release or config; promotion selects the live one. Builder keys carry
publisher-scoped capabilities, including package publishing, promotion and
secrets, or agent publishing and promotion.

Channels live under `channels` routes. A channel has one `agent` object and an
`agent_id`, with transport fields `kind` and `external_bot_id`. The object names
the agent by canonical `publisher/name` slug and includes its display name and
Project attribution.

Private agents use `Aomi-Agent-Key`. Builder agent-key reads and rotation live
under `builder/agents/:agent_id/agent-key`. Hosted MCP uses
`https://<AGENT_MCP_HOST>/<publisher>/<name>`, with a plain slash.

## Build dashboard

New creates skill packages and public, builder-funded agents. The isolated
runner uses the same aomi-build-core commands as the CLI. It compiles optional
Rust tools offline and runs a fixture before returning the canonical tar.
Editing the draft invalidates the bundle. Publishing and promoting are separate.
The CLI tab prepares commands for an existing or new repository. Remote
publish commands set AOMI_BUILD_URL to the dashboard origin. Build and the CLI
use the same promotion payload and release labels from the internal release
formatter. A selected agent configuration can still need a rebuild. A connected
channel describes transport status only. Channel assignment requires an active
agent with a selected configuration.

Model keys show assignments separately from credential validity. A grant whose
agent is missing from the account inventory remains visible until the builder
explicitly removes it and saves.

Credential checks make no inference request. The separate paid test requires
a ready agent, a saved grant and an eligible provider model.
