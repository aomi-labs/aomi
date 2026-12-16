# Projects, packages, agents and channels

The manager owns Projects and their GitHub repository association. Build's
Edge routes resolve the caller before forwarding manager requests. The
server-side client is `@aomi-labs/internal`; its input and response contracts
come from `@aomi-labs/deploy`.

With `MANAGER_ORIGIN` configured, manager routes bypass Fleet. Backend routes
read the environment's private `FLEET` binding and return a non-cacheable 503
when admission fails or the pool is empty. Hosted Edge deployment requires
`FLEET_SERVICE=aomi-fleet-<topology>` for that environment's `Admission`
entrypoint. Environments awaiting cutover keep their prior Edge revision.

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
