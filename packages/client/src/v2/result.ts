import type { Build } from "./build";
import {
  AomiError,
  atomic,
  type Payment,
  type RequestOptions,
} from "./transport";
export type BatchItem = { id: string } & (
  | { status: "retrieved"; bundle: Awaited<ReturnType<Build["retrieve"]>> }
  | { status: "failed"; error: unknown }
  | {
      status: "skipped";
      reason: "dependency" | "cancelled" | "previous_failure";
    }
);
export class RunResult<T = unknown> {
  constructor(
    readonly value: T | null | undefined,
    readonly builds: readonly Build[],
    readonly warnings: readonly string[],
    readonly replayed = false,
  ) {}
  singleBuild() {
    if (this.builds.length !== 1)
      throw new AomiError(
        "build_count",
        "Expected one Build, received " + this.builds.length,
      );
    return this.builds[0];
  }

  /** In-order checkout. Dependencies must point to an earlier Build in this result. */
  async retrieveAll(
    options: RequestOptions & {
      payment: Payment;
      maxTotal: string;
      dependsOn?: Record<string, readonly string[]>;
      continueIndependent?: boolean;
    },
  ) {
    const limit = atomic(options.maxTotal);
    const perBuild = atomic(options.payment.maxPrice);
    const seen = new Set<string>();
    const items = this.builds.map((build) => {
      const dependencies = [...(options.dependsOn?.[build.id] ?? [])];
      if (seen.has(build.id) || dependencies.some((id) => !seen.has(id)))
        throw new AomiError(
          "invalid_dependency",
          "Dependencies must precede each Build",
        );
      seen.add(build.id);
      if (!build.can.retrieve || build.price.amountAtomic === null)
        throw new AomiError(
          build.actions.retrieve.reason ?? "missing_price",
          "Batch contains an unavailable Build",
        );
      const cost = build.purchased
        ? BigInt(0)
        : BigInt(build.price.amountAtomic);
      if (cost > perBuild)
        throw new AomiError("price_above_limit", "Build exceeds maxPrice");
      return { build, cost, dependencies };
    });
    if (Object.keys(options.dependsOn ?? {}).some((id) => !seen.has(id)))
      throw new AomiError("invalid_dependency", "Unknown Build");
    if (items.reduce((sum, item) => sum + item.cost, BigInt(0)) > limit)
      throw new AomiError("price_above_limit", "Batch exceeds maxTotal");
    const result: BatchItem[] = [];
    const done = new Set<string>();
    const payment = { ...options.payment };
    for (const { build, dependencies } of items) {
      const id = build.id;
      if (
        options.signal?.aborted ||
        dependencies.some((dep) => !done.has(dep)) ||
        (!options.continueIndependent && result.length !== done.size)
      ) {
        result.push({
          id,
          status: "skipped",
          reason: options.signal?.aborted
            ? "cancelled"
            : dependencies.some((dep) => !done.has(dep))
              ? "dependency"
              : "previous_failure",
        });
        continue;
      }
      try {
        const bundle = await build.retrieve({
          payment,
          signal: options.signal,
          timeoutMs: options.timeoutMs,
        });
        done.add(id);
        result.push({ id, status: "retrieved", bundle });
      } catch (error) {
        result.push({ id, status: "failed", error });
      }
    }
    return result;
  }
}
