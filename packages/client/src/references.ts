import { PACKAGE_EVM_CHAINS } from "./package-chains";
import { normalizeSolanaCluster, parseChainId } from "./wallet-utils";
import type { Display } from "./agent/types";

export type ReplyFact = NonNullable<Display["references"]>[string];

export function referenceChain(input: string) {
  const id =
    parseChainId(input.replace(/^eip155:/, "")) ??
    PACKAGE_EVM_CHAINS.get(input.toLowerCase());
  return id ? "eip155:" + id : normalizeSolanaCluster(input);
}

export type AomiReference =
  | {
      kind:
        | "asset"
        | "wallet"
        | "workflow"
        | "schedule"
        | "run"
        | "position"
        | "package"
        | "chain"
        | "out"
        | "pnl";
      value: string;
    }
  | {
      kind: "token" | "holding" | "contract" | "tx";
      chain: string;
      address: string;
      owner?: string;
    };

/** A display identity never grants permission to use an address or a wallet. */
export function parseAomiReference(id: string): AomiReference | undefined {
  if (id.length > 240 || /[\s{}|<>]/u.test(id)) return;
  const colon = id.indexOf(":");
  if (colon < 1) return;
  const kind = id.slice(0, colon);
  const value = id.slice(colon + 1);
  switch (kind) {
    case "workflow":
      return /^wf_[a-zA-Z0-9_-]{1,80}@[1-9]\d{0,8}$/.test(value)
        ? { kind, value }
        : undefined;
    case "schedule":
      return /^[a-zA-Z0-9_-]{1,96}(@[1-9]\d{0,8})?$/.test(value)
        ? { kind, value }
        : undefined;
    case "run":
      return /^[a-zA-Z0-9_:-]{1,150}$/.test(value)
        ? { kind, value }
        : undefined;
    case "pnl":
      return /^[+\-]\d{1,12}(?:\.\d{1,8})?(?:%|USD)$/.test(value)
        ? { kind, value }
        : undefined;
    case "chain": {
      const chain = referenceChain(value);
      return chain ? { kind, value: chain } : undefined;
    }
    case "package":
      return /^[a-z0-9][a-z0-9_-]{0,62}\/[a-z0-9][a-z0-9_-]{0,62}$/.test(value)
        ? { kind, value }
        : undefined;
    case "wallet":
      return /^w_[a-zA-Z0-9_-]{1,80}$/.test(value)
        ? { kind, value }
        : undefined;
    case "position":
      return /^[a-zA-Z0-9_:.\/@#-]+$/.test(value) ? { kind, value } : undefined;
    case "out":
      return /^[a-zA-Z0-9_-]+\/[a-zA-Z0-9_-]+$/.test(value)
        ? { kind, value }
        : undefined;
    case "asset":
    case "token":
    case "holding":
    case "tx":
    case "contract": {
      if (
        (kind === "asset" || kind === "token") &&
        /^[a-zA-Z0-9][a-zA-Z0-9.-]{0,23}$/.test(value)
      )
        return { kind: "asset", value };
      if (kind === "asset") return;
      const parts = value.split("/");
      const owner = kind === "holding" ? parts.shift() : undefined;
      if (kind === "holding" && !owner) return;
      const [net, address] = parts;
      if (parts.length !== 2 || !net || !address) return;
      const chain = referenceChain(net);
      if (!chain) return;
      const evm = chain.startsWith("eip155:");
      const valid = evm
        ? kind === "tx"
          ? /^0x[a-fA-F0-9]{64}$/
          : /^0x[a-fA-F0-9]{40}$/
        : kind === "tx"
          ? /^[1-9A-HJ-NP-Za-km-z]{64,88}$/
          : /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
      if (
        !valid.test(address) &&
        !(address === "native" && (kind === "holding" || kind === "token"))
      )
        return;
      return {
        kind,
        chain,
        address: evm ? address.toLowerCase() : address,
        owner,
      };
    }
  }
}

/** Collect host facts from the same answer only. Never inspect tool payloads
 * for markup. A duplicate handle is ambiguous, so neither value wins. */
export function replyFacts(parts: readonly unknown[]) {
  const facts = new Map<string, ReplyFact | undefined>();
  for (const part of parts) {
    if (
      !part ||
      typeof part !== "object" ||
      !("type" in part) ||
      part.type !== "tool-call" ||
      // Code activity mirrors the parent tool's verified reply labels.
      // It is a trace projection, so counting it twice makes a label ambiguous.
      "codeCallId" in part
    )
      continue;
    const { display } = part as { display?: Display };
    for (const [id, fact] of Object.entries(display?.references ?? {})) {
      if (parseAomiReference(id)?.kind !== "out") continue;
      facts.set(id, facts.has(id) ? undefined : fact);
    }
  }
  return facts;
}
