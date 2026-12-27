import type { ThreadId, AgentWalletId } from "./ids";
import { AomiError } from "../api-error";
import type { components } from "../generated/agent-v1/types";
import { validatePipelineArguments } from "../pipeline/schema";
import { Build, builds, singleBuild, type BuildHandle } from "./purchase";
import { BuildHttp, type RequestOptions } from "./build-http";

type Wire = components["schemas"];
export type Tool = Wire["CatalogTool"];
export type TxInput = {
  chain: number;
  to: string;
  data?: string;
  value?: string;
  description?: string;
};
export type RunOptions = RequestOptions & {
  agentWalletId?: AgentWalletId;
  session?: ThreadId;
  intent?: string;
  sender?: string;
  agent?: string;
  packages?: string[];
  replay?: BuildHandle;
};
export type RunInput = RunOptions & { code: string } & (
    | { mode?: "execute"; evidence?: never; build?: never }
    | { mode: "analyze"; evidence?: Record<string, unknown>; build?: never }
    | { mode: "build"; evidence?: Record<string, unknown>; build?: BuildHandle }
  );
export class RunResult<T = unknown> {
  constructor(
    readonly value: T | null | undefined,
    readonly builds: readonly Build[],
    readonly warnings: readonly string[],
    readonly replayed = false,
  ) {}
  singleBuild() {
    return singleBuild(this.builds);
  }
}
type SearchOptions = RequestOptions & {
  limit?: number;
  offset?: number;
  agent?: string;
};
function catalog(transport: BuildHttp) {
  const search = async (q: string, options: SearchOptions = {}) => {
    const query = new URLSearchParams({ q });
    const agent = options.agent;
    if (agent) query.set("agent", agent);
    if (options.limit !== undefined) query.set("limit", String(options.limit));
    if (options.offset !== undefined)
      query.set("offset", String(options.offset));
    const page = await transport.send<Wire["CatalogSearch"]>(
      "/v1/catalog?" + query,
      options,
    );
    return {
      tools: page.tools.tools,
      total: page.tools.total,
      helpers: page.helpers,
      packages: page.packages.packages,
    };
  };
  return {
    search,
    list: (opts?: SearchOptions) => search("", opts),
    async get(name: string, options: RequestOptions = {}) {
      if (!/^[\w-]+$/.test(name))
        throw new TypeError("Expected a catalog tool name");
      const entry = await transport.send<Wire["CatalogEntry"]>(
        "/v1/catalog/" + name,
        options,
      );
      if (!("tool" in entry)) throw new AomiError("invalid_tool");
      return entry.tool;
    },
    async helpers(
      namespace: "evm" | "svm" | "bytes" | "units",
      options: RequestOptions = {},
    ) {
      const page = await transport.send<Wire["CatalogHelpers"]>(
        "/v1/catalog?" + new URLSearchParams({ namespace }),
        options,
      );
      return page.helpers;
    },
    async helper(id: string, options: RequestOptions = {}) {
      if (!/^[a-z]+\.\w+$/.test(id))
        throw new TypeError("Expected a helper identifier");
      const entry = await transport.send<Wire["CatalogEntry"]>(
        "/v1/catalog/" + id,
        options,
      );
      if (!("signature" in entry)) throw new AomiError("invalid_catalog");
      return entry;
    },
  };
}

export class CodeMode {
  readonly tools;
  readonly builds;
  #transport: BuildHttp;
  constructor(...args: ConstructorParameters<typeof BuildHttp>) {
    this.#transport = new BuildHttp(...args);
    this.tools = catalog(this.#transport);
    this.builds = builds(this.#transport);
  }
  fromPage(page: Pick<Wire["EventPage"], "builds" | "cap">) {
    return (page.builds ?? []).map(
      (b) => new Build(this.#transport, b, page.cap),
    );
  }
  async run<T = unknown>(input: RunInput): Promise<RunResult<T>> {
    const {
      code,
      mode,
      evidence,
      build,
      sender,
      agent,
      packages,
      agentWalletId,
    } = input;
    if (!code.trim()) throw new TypeError("Supply a TypeScript body");
    if (
      build &&
      (build.origin !== this.#transport.origin ||
        sender ||
        input.session ||
        agentWalletId ||
        input.intent ||
        input.replay)
    ) {
      throw new TypeError(
        "Extend a Build in its original environment with its original wallet and intent",
      );
    }
    if (
      agentWalletId !== undefined &&
      (!agentWalletId ||
        sender !== undefined ||
        !this.#transport.authenticated ||
        this.#transport.project ||
        input.replay?.cap)
    )
      throw new AomiError("wallet_mismatch");
    if (this.#transport.project) {
      if (!build && !sender?.trim())
        throw new TypeError("Supply the customer sender for project runs");
      if (input.session || input.replay?.cap)
        throw new AomiError("project_forbidden");
    }
    if (
      input.replay &&
      (!input.idempotencyKey ||
        input.replay.origin !== this.#transport.origin ||
        (input.replay.cap === undefined
          ? !this.#transport.authenticated
          : !/^cap_[^\s]+$/.test(input.replay.cap)))
    )
      throw new TypeError(
        "Replay requires the original environment, capability and idempotency key",
      );
    const result = await this.#transport.send<Wire["BuildRunResult"]>(
      "/v1/run",
      input,
      {
        revision: 1,
        code,
        mode,
        evidence,
        build: build?.id,
        sender,
        agent,
        packages,
        session: input.session,
        intent: input.intent,
        agent_wallet_id: agentWalletId,
      },
      build?.cap ?? input.replay?.cap,
    );
    if (!Array.isArray(result.builds))
      throw new AomiError("invalid_result", "Expected a Build list");
    if (
      input.replay &&
      !result.builds.some(
        (b) => b.id === input.replay?.id && b.digest === input.replay.digest,
      )
    )
      throw new AomiError(
        "replay_mismatch",
        "The replay did not return the original Build",
      );
    if (
      this.#transport.authenticated &&
      !input.replay?.cap &&
      !build?.cap &&
      result.cap
    )
      throw new AomiError("owner_mismatch", "Expected an account-owned Build");
    return new RunResult(
      result.value as T,
      this.fromPage({
        builds: result.builds,
        cap: result.cap ?? input.replay?.cap,
      }),
      result.builds.flatMap((b) => b.warnings ?? []),
      result.replayed,
    );
  }
  async call<T = unknown>(
    tool: string | Tool,
    args: Record<string, unknown>,
    options: RunOptions & { simulate?: "evm" | "svm" } = {},
  ) {
    const name = typeof tool === "string" ? tool : tool.name;
    if (typeof tool !== "string" && tool.input_schema)
      validatePipelineArguments(args, tool.input_schema);
    const family =
      options.simulate ??
      (name.startsWith("evm_stage_")
        ? "evm"
        : name.startsWith("svm_stage_")
          ? "svm"
          : undefined);
    const call = `await tools[${JSON.stringify(name)}](${jsonArgs(args)})`;
    const code = family
      ? [
          `const result = ${call};`,
          `await tools[${JSON.stringify(family + "_simulate")}]({steps:(result as {steps:string[]}).steps});`,
          "return result",
        ].join("\n")
      : `return ${call}`;
    return this.run<T>({ ...options, code });
  }
  tx(
    {
      chain,
      to,
      data = "0x",
      value = "0",
      description = "Contract call",
    }: TxInput,
    options: RunOptions = {},
  ) {
    return this.call(
      "evm_stage_tx",
      {
        chain_id: chain,
        to,
        data: { signature: "", args: [], raw: data },
        value,
        description,
      },
      options,
    );
  }
}

// A JSON literal keeps user text out of executable syntax. Reject values
// that JSON or an object literal would silently drop, round or reinterpret.
function jsonArgs(input: Record<string, unknown>) {
  return JSON.stringify(input, (key, value: unknown) => {
    if (
      key !== "__proto__" &&
      (value === null ||
        typeof value === "string" ||
        typeof value === "boolean" ||
        Number.isSafeInteger(value) ||
        Array.isArray(value) ||
        (typeof value === "object" &&
          Object.getPrototypeOf(value) === Object.prototype))
    )
      return value;
    throw new TypeError(
      "Use JSON values and pass exact decimal amounts as strings",
    );
  });
}
