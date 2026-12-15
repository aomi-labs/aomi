/** Accept IDs restored from storage while preventing swaps between SDK resources.
 * Network boundaries still validate untrusted strings.
 */
declare const resource: unique symbol;
type Id<Kind extends string> = string & { readonly [resource]?: Kind };
export type BuildId = Id<"build">;
export type ThreadId = Id<"thread">;
export type CommitId = Id<"commit">;
export type AgentWalletId = Id<"agent-wallet">;
export type BuildCapability = Id<"build-capability">;
