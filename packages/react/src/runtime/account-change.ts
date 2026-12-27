import type { RuntimeAccount } from "../query/display-cache";

/** Everything that decides whose chats this runtime may show. */
export type RuntimeOwner = {
  backendUrl: string;
  agentScope: string;
  account: RuntimeAccount | null | undefined;
  /** The credential source requests are signed with. */
  authSource: unknown;
};

/**
 * - `keep`: same owner; running turns continue.
 * - `start-over`: another user or backend; every chat and draft is dropped.
 * - `sign-in`: a guest signed in and requests now go out differently; the
 *   guest's chats close but the unsent draft moves to the signed-in chat.
 */
export type AccountChange = "keep" | "start-over" | "sign-in";

export function accountChange(
  previous: RuntimeOwner,
  next: RuntimeOwner,
): AccountChange {
  if (
    previous.backendUrl !== next.backendUrl ||
    previous.agentScope !== next.agentScope
  )
    return "start-over";
  const previousUser =
    previous.account?.kind === "user" ? previous.account.id : null;
  const nextUser = next.account?.kind === "user" ? next.account.id : null;
  if (previousUser) return previousUser === nextUser ? "keep" : "start-over";
  // Cookie guest ids and canonical user ids are different namespaces.
  if (previous.account?.kind === "guest") {
    if (nextUser) return "sign-in";
    if (previous.account.id !== next.account?.id) return "start-over";
  }
  return nextUser && previous.authSource !== next.authSource
    ? "sign-in"
    : "keep";
}
