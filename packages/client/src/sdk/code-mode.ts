import type { ThreadId, AgentWalletId } from "./ids";
import { AomiError } from "../api-error";
import type { AomiClient } from "../client";
import type { components } from "../generated/agent-v1/types";
import type { AomiOptions } from "./aomi";
import type { AomiCommits } from "./commits";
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
export type RunInput = RunOptions &
  (
    | { program: string; plan?: never }
    | { plan: { readonly stmts: readonly object[] }; program?: never }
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
      packages: page.packages.packages,
    };
  };
  return {
    search,
    list: (opts?: SearchOptions) => search("", opts),
    async get(name: string, options: RequestOptions = {}) {
      if (!/^[\w-]+$/.test(name) || name === "dsl")
        throw new TypeError("Expected a catalog tool name");
      const entry = await transport.send<Wire["CatalogEntry"]>(
        "/v1/catalog/" + name,
        options,
      );
      if (!("tool" in entry)) throw new AomiError("invalid_tool");
      return entry.tool;
    },
    async dsl(options: RequestOptions = {}) {
      const entry = await transport.send<Wire["CatalogEntry"]>(
        "/v1/catalog/dsl",
        options,
      );
      if (!("guide" in entry)) throw new AomiError("invalid_catalog");
      return entry.guide;
    },
  };
}

export class CodeMode {
  readonly tools;
  readonly builds;
  #transport: BuildHttp;
  constructor(raw: AomiClient, commits: AomiCommits, options: AomiOptions) {
    this.#transport = new BuildHttp(raw, commits, options);
    this.tools = catalog(this.#transport);
    this.builds = builds(this.#transport);
  }
  fromPage(page: Pick<Wire["EventPage"], "builds" | "cap">) {
    return (page.builds ?? []).map(
      (b) => new Build(this.#transport, b, page.cap),
    );
  }
  async run<T = unknown>(input: RunInput): Promise<RunResult<T>> {
    const { program, plan, sender, agent, packages, agentWalletId } = input;
    if (
      agentWalletId !== undefined &&
      (!agentWalletId ||
        sender !== undefined ||
        !this.#transport.authenticated ||
        this.#transport.project ||
        input.replay?.cap)
    )
      throw new AomiError("wallet_mismatch");
    if (this.#transport.project && !sender)
      throw new TypeError("Supply the customer sender for project runs");
    if ((program === undefined) === (plan === undefined))
      throw new TypeError("Supply exactly one program or plan");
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
        program,
        plan,
        sender,
        agent,
        packages,
        session: input.session,
        intent: input.intent,
        agent_wallet_id: agentWalletId,
      },
      input.replay?.cap,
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
    if (this.#transport.authenticated && !input.replay?.cap && result.cap)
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
    return this.run<T>({ ...options, plan: callPlan(name, args, family) });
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
      { chain_id: chain, to, data, value, description },
      options,
    );
  }
}

function literal(value: unknown): object {
  if (value === null) return { expr: "null" };
  if (typeof value === "boolean") return { expr: "bool", value };
  if (typeof value === "string") return { expr: "str", value };
  if (typeof value === "number" && Number.isSafeInteger(value))
    return { expr: "number", value: String(value) };
  if (Array.isArray(value))
    return { expr: "array", items: value.map((item) => literal(item)) };
  if (
    typeof value === "object" &&
    Object.getPrototypeOf(value) === Object.prototype
  )
    return {
      expr: "object",
      entries: Object.entries(value).map(([key, v]) => ({
        key,
        value: literal(v),
      })),
    };
  throw new TypeError(
    "Use JSON values and pass exact decimal amounts as strings",
  );
}

function callPlan(
  tool: string,
  input: Record<string, unknown>,
  simulate?: "evm" | "svm",
) {
  const args = Object.entries(input).map(([key, v]) => ({
    key,
    value: { arg: "expr", value: literal(v) },
  }));
  const stmts: object[] = [
    { kind: "run", bind: "result", pipeline: [{ tool, args }] },
  ];
  if (simulate) {
    const value = {
      arg: "ref",
      root: "result",
      path: [{ seg: "field", of: "steps" }],
    };
    stmts.push(
      {
        kind: "run",
        bind: "simulation",
        pipeline: [
          { tool: simulate + "_simulate", args: [{ key: "steps", value }] },
        ],
      },
      { kind: "return", value: { root: "result", path: [] } },
    );
  }
  return { stmts };
}
