import type { SignalRef } from "../types";

export class IdentityConflictError extends Error {
  readonly code = "identity_conflict";

  constructor(
    readonly owners: readonly string[],
    readonly signalType: SignalRef["type"] = "identity",
    /** A credential an owner other than the caller holds, for a merge offer. */
    readonly signal?: SignalRef,
    /** The account that holds `signal`. */
    readonly signalOwner?: string,
  ) {
    super("identity_conflict");
    this.name = "IdentityConflictError";
  }
}
