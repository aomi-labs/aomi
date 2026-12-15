import { AomiError } from "../api-error";
import type { AomiClient } from "../client";
import { CommitController, type CommitCapabilities } from "../commits";
import { validatePipelineArguments, withTopic } from "../pipeline/schema";
import type { PipelineTransport } from "../pipeline/transport";
import type {
  EvmSimulatedBuild,
  PipelineCommitOptions,
  PipelineMutationOptions,
  SvmSimulatedBuild,
} from "../pipeline/types";
import { assertBuildBatch } from "./commit-batch";
import { CommitHandle } from "./commits";

type Scope = { agent?: string; package?: string };
type Envelope = EvmSimulatedBuild | SvmSimulatedBuild;
type PortablePreview = Pick<
  Envelope,
  "actions" | "digest" | "expiresAt" | "simulation"
> &
  Pick<Envelope["simulation"], "balanceChanges" | "approvals"> & {
    raw: Envelope;
    chainFamily: Envelope["family"];
    commit(options?: PipelineCommitOptions): Promise<CommitHandle>;
  };

/**
 * @deprecated Compatibility for portable, attested Pipeline Builds. A portable
 * envelope has no Build id or checkout. Use Aomi.call or Aomi.run for new work.
 */
export class AomiPipeline {
  constructor(
    private readonly raw: PipelineTransport,
    private readonly client: AomiClient,
    private readonly capabilities: CommitCapabilities = {},
  ) {}

  scope({ agent, package: id }: Scope = {}) {
    const directory = this.raw.agent(agent);
    return id ? directory.package(id) : directory;
  }

  async build(
    name: string,
    args: Record<string, unknown>,
    options: Scope &
      PipelineMutationOptions & { chainFamily?: "evm" | "svm" } = {},
  ): Promise<PortablePreview> {
    const { agent, package: id, chainFamily, ...mutation } = options;
    const directory = this.scope({ agent, package: id });
    const descriptor = await directory.operation(name);
    args = withTopic(args, name, descriptor.inputSchema);
    validatePipelineArguments(args, descriptor.inputSchema);
    const family =
      chainFamily ??
      descriptor.chainFamily ??
      (name.startsWith("svm_") ||
      "cluster" in args ||
      "instructions" in args ||
      "transaction" in args
        ? "svm"
        : "evm");
    if (family !== "evm" && family !== "svm")
      throw new AomiError("invalid_chain_family", "Expected evm or svm");
    const input = {
      ...directory.executionScope,
      operation: descriptor.href.split("?")[0]!,
      arguments: args,
    };
    const raw = await this.raw[family].build(input, mutation);
    if (raw.family !== family || raw.status !== "simulated" || !raw.digest)
      throw new AomiError(
        "invalid_build",
        "Expected a simulated Build for the requested family",
      );
    return {
      raw,
      chainFamily: family,
      actions: raw.actions,
      digest: raw.digest,
      expiresAt: raw.expiresAt,
      simulation: raw.simulation,
      balanceChanges: raw.simulation.balanceChanges,
      approvals: raw.simulation.approvals,
      commit: async (options?: PipelineCommitOptions) => {
        const result =
          raw.family === "evm"
            ? await this.raw.evm.commit(raw, options)
            : await this.raw.svm.commit(raw, options);
        const leader = assertBuildBatch(result);
        if (result.digest !== raw.digest || result.family !== family)
          throw new AomiError(
            "invalid_commit",
            "Commit did not match the reviewed Build",
          );
        const controller = new CommitController(
          this.client,
          result.thread_id,
          this.capabilities,
          "pipeline",
        );
        for (const view of result.commits) controller.ingest(view);
        return new CommitHandle(leader.commit_id, controller);
      },
    };
  }
}
