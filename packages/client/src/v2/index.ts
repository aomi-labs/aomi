export { bindTool } from "./pinned";
export {
  Execution,
  type ExternalTracker,
  type ExecutionStatus,
} from "./execution";
import { validatePipelineArguments } from "../pipeline/schema";
import { Build, builds, type Handle, type Preview } from "./build";
import { Program, callPlan, type Plan, type ToolArgs } from "./plan";
import {
  Transport,
  AomiError,
  type ClientOptions,
  type WriteOptions,
  type RequestOptions,
} from "./transport";
export { Build, type Handle, type Transaction } from "./build";
export {
  AomiError,
  PaymentRequired,
  x402,
  oauth,
  type ClientOptions,
  type Payment,
  type RequestOptions,
  type WriteOptions,
} from "./transport";
export { Program, type Plan, type ToolArgs } from "./plan";

import { RunResult } from "./result";
import { Conversation, type ChatOptions, type Checkpoint } from "./chat";
export { RunResult };
export { ChatResult, type ChatOptions, type Checkpoint } from "./chat";
export type RunOptions = WriteOptions & {
  session?: string;
  intent?: string;
  sender?: string;
  agent?: string;
  packages?: string[];
  /** A replay of an anonymous run also requires its original request key. */
  replay?: Handle;
};
type Input =
  | { program: string; plan?: never }
  | { plan: Plan; program?: never };
type SearchOptions = RequestOptions & {
  limit?: number;
  offset?: number;
  agent?: string;
};
export type Tool = {
  name: string;
  description: string;
  chain?: string;
  input_schema?: Record<string, unknown>;
};
type Catalog = {
  tools: { tools: Tool[]; total: number };
  packages: { packages: { id: string; description: string }[]; total: number };
};
function catalog(transport: Transport, defaultAgent?: string) {
  const search = async (q: string, options: SearchOptions = {}) => {
    const query = new URLSearchParams({ q });
    const agent = options.agent ?? defaultAgent;
    if (agent) query.set("agent", agent);
    if (options.limit !== undefined) query.set("limit", String(options.limit));
    if (options.offset !== undefined)
      query.set("offset", String(options.offset));
    const page = await transport.send<Catalog>("/v1/catalog?" + query, options);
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
      const query = defaultAgent
        ? "?" + new URLSearchParams({ agent: defaultAgent })
        : "";
      const result = await transport.send<{ tool: Tool }>(
        "/v1/catalog/" + name + query,
        options,
      );
      return result.tool;
    },
    async dsl(options: RequestOptions = {}) {
      return (
        await transport.send<{ guide: string }>("/v1/catalog/dsl", options)
      ).guide;
    },
  };
}

/** Build API preview. Credentials for the legacy client are never forwarded. */
export class Aomi {
  #transport: Transport;
  #agent?: string;
  readonly tools;
  readonly builds;
  constructor(options: ClientOptions = {}) {
    this.#transport = new Transport(options);
    this.#agent = options.agent;
    this.tools = catalog(this.#transport, this.#agent);
    this.builds = builds(this.#transport);
  }
  session(id?: string) {
    return new Conversation(this, this.#transport, this.#agent, id);
  }
  chat(message: string, options: ChatOptions = {}) {
    return this.session().chat(message, options);
  }
  stream(message: string, options: ChatOptions = {}) {
    return this.session().stream(message, options);
  }
  resume(checkpoint: Checkpoint, options: ChatOptions = {}) {
    return this.session(checkpoint.sessionId).resume(checkpoint, options);
  }
  program() {
    return new Program();
  }
  async run<T = unknown>(input: Input & RunOptions): Promise<RunResult<T>> {
    const { program, plan, sender, packages, agent = this.#agent } = input;
    if (this.#transport.project && !sender)
      throw new TypeError("Supply the customer sender for project runs");
    if ((program === undefined) === (plan === undefined))
      throw new TypeError("Supply exactly one program or plan");
    if (
      input.replay &&
      (!input.idempotencyKey ||
        input.replay.environment !== this.#transport.environment ||
        (input.replay.cap === undefined
          ? !this.#transport.authenticated
          : !/^cap_[^\s]+$/.test(input.replay.cap)))
    )
      throw new TypeError(
        "Replay requires the original environment, capability and idempotency key",
      );
    const result = await this.#transport.send<{
      value: T;
      builds: Preview[];
      cap?: string;
      warnings?: string[];
      replayed?: boolean;
    }>(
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
      result.value,
      result.builds.map(
        (b) => new Build(this.#transport, b, result.cap ?? input.replay?.cap),
      ),
      result.warnings ?? [],
      result.replayed === true,
    );
  }
  async call<T = unknown>(
    tool: string | Tool,
    args: ToolArgs,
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
    }: {
      chain: number;
      to: string;
      data?: string;
      value?: string;
      description?: string;
    },
    options: RunOptions = {},
  ) {
    return this.call(
      "evm_stage_tx",
      { chain_id: chain, to, data, value, description },
      options,
    );
  }
}
