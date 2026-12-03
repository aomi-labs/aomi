import { MCP_TOOL_SCOPES } from "@aomi-labs/account/policy";
import { describe, expect, it } from "vitest";

import publicApi from "../../../apps/portal/openapi/aomi-agent-v1.json";

describe("public Agent, Pipeline, and Account OpenAPI snapshot", () => {
  it("freezes the Rust route manifest and excludes deleted chat controllers", () => {
    expect(publicApi["x-aomi-route-manifest"]).toHaveLength(111);
    // An agent's operations and packages; the retired app and skill routes are gone.
    expect(
      publicApi["x-aomi-route-manifest"].filter((route: string) =>
        /\/v1\/pipeline\/(apps|skills)\b/u.test(route),
      ),
    ).toEqual([]);
    expect(publicApi["x-aomi-route-manifest"]).toContain(
      "POST /v1/pipeline/packages/{package}/operations/{operation}",
    );
    // The two-purchase Task API (product-mono #1356): prepare, then status
    // and result by quote.
    for (const route of [
      "POST /v1/task/build",
      "POST /v1/task/{quoteId}/status",
      "POST /v1/task/{quoteId}/result",
    ])
      expect(publicApi["x-aomi-route-manifest"]).toContain(route);
    expect(publicApi["x-aomi-route-manifest"]).toContain(
      "GET /v1/builder/credits",
    );
    expect(publicApi["x-aomi-route-manifest"]).toContain(
      "POST /v1/account/credits/funding-events",
    );
    expect(publicApi.paths["/v1/task/build"].post).toMatchObject({
      operationId: "prepareTask",
      security: [],
    });
    expect(
      publicApi.components.securitySchemes.aomiOAuth.flows.authorizationCode
        .scopes,
    ).not.toHaveProperty("task:build");
    expect(
      publicApi.components.securitySchemes.aomiOAuth["x-aomi-resources"],
    ).not.toHaveProperty("task");
    expect(publicApi.components.schemas).not.toHaveProperty(
      "TaskAuthorization",
    );
    expect(publicApi.paths["/v1/task/build"].post.parameters).toContainEqual({
      in: "header",
      name: "Payment-Signature",
      schema: { type: "string" },
    });
    // The unified MCP locked to one agent (`/v1/mcp/{publisher}/{name}`).
    expect(
      publicApi.paths["/v1/mcp/{publisher}/{name}"].post.operationId,
    ).toBe("agentMcp");
    expect(publicApi["x-aomi-mcp-tool-scopes"]).toEqual(MCP_TOOL_SCOPES);
    const methods = new Set(["get", "post", "put", "patch", "delete"]);
    const routes = Object.entries(publicApi.paths).flatMap(
      ([path, operations]) =>
        Object.keys(operations)
          .filter((method) => methods.has(method))
          .map((method) => `${method.toUpperCase()} ${path}`),
    );
    expect([...publicApi["x-aomi-route-manifest"]].sort()).toEqual(
      routes.sort(),
    );
    expect(
      publicApi["x-aomi-route-manifest"].filter((route) =>
        /\/v1\/account\/packages/.test(route),
      ),
    ).toEqual([
      "DELETE /v1/account/packages/{packageId}",
      "DELETE /v1/account/packages/{packageId}/choice",
      "DELETE /v1/account/packages/{packageId}/secrets/{slot}",
      "GET /v1/account/packages",
      "POST /v1/account/packages/activate",
      "PUT /v1/account/packages/{packageId}/choice",
      "PUT /v1/account/packages/{packageId}/secrets/{slot}",
    ]);
    expect(
      publicApi["x-aomi-route-manifest"].filter((route) =>
        route.includes("/v1/agent/"),
      ),
    ).toEqual([
      "DELETE /v1/agent/sessions/{sessionId}",
      "GET /v1/agent/chat/{sessionId}",
      "GET /v1/agent/chat/{sessionId}/stream",
      "GET /v1/agent/sessions",
      "GET /v1/agent/sessions/{sessionId}",
      "PATCH /v1/agent/sessions/{sessionId}",
      "POST /v1/agent/chat",
      "POST /v1/agent/chat/{sessionId}/actions/{actionId}/result",
      "POST /v1/agent/chat/{sessionId}/interrupt",
      "POST /v1/agent/chat/{sessionId}/steer",
    ]);
    for (const removed of ["chat", "state", "interrupt"].map(
      (route) => `/api/thread/${route}`,
    )) {
      expect(publicApi.paths).not.toHaveProperty(removed);
    }
    // One Aomi MCP; the retired agent and pipeline MCP paths are gone.
    expect(publicApi.paths["/v1/mcp"].post.operationId).toBe("mcp");
    for (const retired of ["/v1/agent/mcp", "/v1/pipeline/mcp", "/v1/agents/{agent}/mcp"]) {
      expect(publicApi.paths).not.toHaveProperty(retired);
    }
  });

  it("binds public durable Pipeline continuations to execution scope and canonical reviews", () => {
    const paths = publicApi.paths;
    // A commit continues only under its own chain family.
    const operations = [
      paths["/v1/pipeline/evm/commits/{commitId}"].get,
      paths["/v1/pipeline/evm/commits/{commitId}/manual"].post,
      paths["/v1/pipeline/evm/commits/{commitId}/wallet-attempts"].post,
      paths[
        "/v1/pipeline/evm/commits/{commitId}/wallet-attempts/{attemptId}/report"
      ].post,
      paths["/v1/pipeline/svm/commits/{commitId}"].get,
      paths["/v1/pipeline/svm/commits/{commitId}/manual"].post,
      paths["/v1/pipeline/svm/commits/{commitId}/wallet-attempts"].post,
      paths[
        "/v1/pipeline/svm/commits/{commitId}/wallet-attempts/{attemptId}/report"
      ].post,
    ];
    for (const operation of operations) {
      expect(operation.security).toEqual([{ aomiOAuth: ["pipeline:execute"] }]);
      expect(operation.parameters).toContainEqual(
        expect.objectContaining({
          name: "x-thread-id",
          in: "header",
          required: true,
        }),
      );
    }
    expect(
      publicApi.components.schemas.PipelineEvmCommitResult.properties,
    ).toMatchObject({
      actions: { items: { $ref: "#/components/schemas/Action" } },
      commits: { items: { $ref: "#/components/schemas/CommitView" } },
      thread_id: { type: "string" },
      requests: { items: { $ref: "#/components/schemas/ActionRequest" } },
    });
    for (const family of ["evm", "svm"] as const)
      expect(
        publicApi.components.schemas[
          family === "evm"
            ? "PipelineEvmCommitResult"
            : "PipelineSvmCommitResult"
        ].properties.family,
      ).toMatchObject({ const: family });
    expect(publicApi.components.schemas.TaskSummary.required).toContain(
      "transactionSafety",
    );
  });

  it("defines one concrete Event stream with Action as an Event", () => {
    const schemas = publicApi.components.schemas;
    expect(publicApi.info.description).toBe(
      "Intent enters the runtime; one ordered stream of concrete Events leaves it. Actions are durable Events whose nested ActionRequest requires a client response.",
    );
    expect(schemas.ConcreteEvent).toMatchObject({
      discriminator: { propertyName: "type" },
      oneOf: expect.arrayContaining([
        { $ref: "#/components/schemas/MessageEvent" },
        { $ref: "#/components/schemas/TurnStateChangedEvent" },
        { $ref: "#/components/schemas/Action" },
      ]),
    });
    expect(schemas.ConcreteEvent.discriminator.mapping.action).toBe(
      "#/components/schemas/Action",
    );
    expect(schemas.EventPage).toMatchObject({
      required: ["session_id", "cursor", "events", "has_more"],
      additionalProperties: false,
      properties: {
        events: {
          type: "array",
          items: { $ref: "#/components/schemas/ConcreteEvent" },
        },
      },
    });
    expect(schemas.Action.allOf).toContainEqual({
      $ref: "#/components/schemas/EventMeta",
    });
  });

  it("keeps transaction types nested in ActionRequest and out of Event vocabulary", () => {
    const schemas = publicApi.components.schemas;
    const requestTypes = schemas.ActionRequest.oneOf.map((variant) =>
      "properties" in variant
        ? variant.properties.type.const
        : variant.allOf[1].properties.type.const,
    );
    expect(requestTypes).toEqual(["execute_evm", "execute_svm", "sign"]);
    expect(schemas.AssembledEvmTransaction.required).toEqual([
      "chain_id",
      "from",
      "to",
      "data",
      "label",
      "kind",
    ]);
    expect(schemas.AssembledEvmTransaction.properties).not.toHaveProperty(
      "status",
    );
    for (const deleted of [
      "Activity",
      "AgentActivity",
      "AgentAction",
      "AgentDelta",
      "TxApproval",
      "WalletRequest",
      "SigPending",
      "ChatStateResponse",
    ]) {
      expect(schemas).not.toHaveProperty(deleted);
    }
  });

  it("limits client UserState to connection, wallets, wallet picks, preferences, and extensions", () => {
    expect(publicApi.components.schemas.UserState.properties).toEqual({
      connection: { $ref: "#/components/schemas/UserStateConnection" },
      evm: { $ref: "#/components/schemas/UserStateEvm" },
      svm: { $ref: "#/components/schemas/UserStateSvm" },
      preferences: { type: "object", additionalProperties: true },
      ext: { type: "object", additionalProperties: true },
      wallet_pick: expect.objectContaining({ type: "object" }),
      wallet_presence: expect.objectContaining({ type: "array" }),
      active_wallet: { $ref: "#/components/schemas/ActiveWallet" },
    });
    expect(
      publicApi.components.schemas.UserStateConnection.additionalProperties,
    ).toBe(false);
    expect(publicApi.components.schemas.UserStateEvm.additionalProperties).toBe(
      false,
    );
    expect(publicApi.components.schemas.UserStateSvm.additionalProperties).toBe(
      false,
    );
  });
});
