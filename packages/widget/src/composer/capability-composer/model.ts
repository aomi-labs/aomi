import {
  mentionGroups,
  type CapabilityKind,
  type CapabilityHint,
  type MentionGroup,
  type PortfolioPosition,
} from "@aomi-labs/client";
import type { FC } from "react";
import type { TokenResult } from "@aomi-labs/client/trace";

export type { CapabilityKind };

export type CapabilityMention = {
  key: string;
  kind: CapabilityKind;
  id: string;
  label: string;
  description?: string;
  agentName?: string;
  /** A wallet: the `w_N` id of each of its addresses (EVM, SVM). */
  walletIds?: string[];
  /** Corresponding addresses for scoping a grouped holding to the tagged wallets. */
  walletAddresses?: string[];
  /** One market chip can refer to several exact portfolio keys. */
  positionMembers?: string[];
  chainTarget?:
    | { family: "evm"; chainId: number }
    | { family: "svm"; networkId: string };
  /** A token: every deployment, `<chain>/<address>`; `id` is the first. */
  deployments?: string[];
  holdings?: CapabilityHint["holdings"];
  tagPositions?: CapabilityHint["tagPositions"];
  /** A position: the package that reads it. */
  package?: string;
};

/** A tag to insert. An agent's id is its `publisher/name`. `text` is
 * written before the tag ("Withdraw WETH from"); `thread` holds the request
 * until that chat's composer is the one on screen. */
export type CapabilityMentionRequest = Pick<
  CapabilityMention,
  "kind" | "id"
> & {
  text?: string;
  thread?: string;
  /** The account and chat whose composer took it but went away before it
   * could tag; only theirs may take it again. */
  scope?: string;
  /** One portfolio selection, inserted as a single draft. */
  tags?: readonly PickerItem[];
  /** A fresh ask: it replaces whatever the chat's draft held (an empty
   * new chat is reused, so an earlier ask's tag would still be there). */
  replace?: boolean;
};

/** A host's request to open the composer with one agent already tagged. */
export type AgentTagRequest = { agent: string };

/** Each frame's composer, by the frame's display cache client: a page may
 * embed several, and nothing else on it hears a request. */
const composers = new WeakMap<
  object,
  (request: CapabilityMentionRequest) => boolean
>();
/** A request for a chat whose composer has not mounted yet. */
const held = new WeakMap<object, CapabilityMentionRequest>();

/** Ask `frame`'s composer to tag a catalog capability and take the focus. */
export function requestCapabilityMention(
  request: CapabilityMentionRequest,
  frame: object | undefined,
): void {
  if (!frame) return;
  const taken = composers.get(frame)?.(request) ?? false;
  // One handed back never replaces a newer one that is waiting.
  if (request.thread && !taken && !(request.scope && held.has(frame)))
    held.set(frame, request);
}

/** Receive `frame`'s requests until the returned function is called; a held
 * request is offered at once. `receive` says whether it took the request. */
export function onCapabilityMentionRequest(
  frame: object,
  receive: (request: CapabilityMentionRequest) => boolean,
): () => void {
  composers.set(frame, receive);
  const waiting = held.get(frame);
  if (waiting && receive(waiting)) held.delete(frame);
  return () => {
    if (composers.get(frame) === receive) composers.delete(frame);
  };
}

/** What a person calls each kind. */
export const MENTION_NOUN: Record<CapabilityKind, string> = {
  agent: "Agent",
  package: "Package",
  chain: "Network",
  wallet: "Wallet",
  token: "Token",
  position: "Position",
};

export type PickerItem = CapabilityMention & {
  disabled?: boolean;
  searchText: string;
  Icon: FC<{ className?: string }>;
  /** The file `Icon` draws, to load it before the row shows. */
  iconUrl?: string | null;
  fullDescription?: string;
  chainIds?: number[];
  /** Test and local networks stay out of the picker until searched for. */
  testnet?: boolean;
  /** A "$" row: the search result it shows; its chain's mark when an
   * "@chain" tag scoped the search. */
  token?: TokenResult;
  /** A "$" row for a token the person holds: what they hold of it. */
  holding?: string;
  /** A "$" row for one of the user's portfolio positions. */
  position?: PortfolioPosition;
  ChainMark?: FC<{ className?: string }>;
};

export type PickerGroup = MentionGroup<PickerItem>;

/** The picker's sections for an "@" query; the CLI ranks the same way. */
export function pickerGroups(
  items: PickerItem[],
  query: string,
): PickerGroup[] {
  return mentionGroups(items, query);
}
