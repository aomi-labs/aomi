// The builder's read models, apart from the fetch client so fixtures and
// browser suites can use them without the app's `@/` imports.
import type {
  ActivationCode,
  Agent,
  AgentRelease,
  IssuedCode,
  Package,
  PackageRelease,
  PackageToken,
  Publisher,
  ReleaseKind,
  SlotStatus,
  Source,
} from "@aomi-labs/internal/manager";

export type {
  ActivationCode,
  Agent,
  AgentRelease,
  IssuedCode,
  Package,
  PackageRelease,
  PackageToken,
  Publisher,
  ReleaseKind,
  SlotStatus,
  Source,
};

export type Release = PackageRelease | AgentRelease;
export type ReleaseList = { live: number | null; releases: Release[] };

/** A builder key as the Edge lists it. Times are unix seconds. */
export type BuilderKey = {
  id: number;
  prefix: string;
  label: string | null;
  capabilities: string[];
  /** The publisher a `publisher:observe` key reads. */
  publisher: string | null;
  createdAt: number;
  lastUsedAt: number | null;
  revokedAt: number | null;
};
