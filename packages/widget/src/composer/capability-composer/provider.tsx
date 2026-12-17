"use client";
import { useComposerRuntime } from "@assistant-ui/react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type FormEvent,
  type ReactNode,
  type SetStateAction,
} from "react";
import {
  useAomiDisplayCache,
  useChatView,
  useControl,
  useThreadContext,
} from "@aomi-labs/react";
import { capabilityHintPayload } from "@aomi-labs/client";
import { useOptionalPortfolio } from "@/portfolio/portfolio-context";
import { expandPositions, holder } from "./positions";
import { isControlled } from "@/portfolio/model";
import { walletOf } from "@aomi-labs/client/trace";
import {
  normalizeAomiRouting,
  routedAgent,
  type AomiRoutingConfig,
} from "@/controls/routing";
import {
  onCapabilityMentionRequest,
  type AgentTagRequest,
  type CapabilityMention,
  type CapabilityMentionRequest,
} from "./model";

type CapabilityComposerContextValue = {
  mentions: CapabilityMention[];
  /** Explicit host tag, else the routed agent; a listed agent is not selection. */
  selectedAgent: AgentTagRequest | null;
  /** Tags are hints for `aomi/main`, so they are offered only while the chat talks to it. */
  hintsEnabled: boolean;
  hostError: string | null;
  capabilityPickerRequest: number;
  /** A host agent tag or the Library's "Use in chat", waiting for the input. */
  tagRequest: CapabilityMentionRequest | null;
  consumeTagRequest: () => void;
  openCapabilityPicker: () => void;
  consumeCapabilityPickerRequest: () => void;
  addMention: (mention: CapabilityMention) => void;
  retainMentions: (keys: readonly string[]) => void;
  prepareSubmit: (event: FormEvent<HTMLFormElement>) => void;
  allowAgentMentions: boolean;
};

const CapabilityComposerContext =
  createContext<CapabilityComposerContextValue | null>(null);

/** The composer state, or null where the chat composer is not mounted. */
export function useOptionalCapabilityComposer(): CapabilityComposerContextValue | null {
  return useContext(CapabilityComposerContext);
}

export function useCapabilityComposer(): CapabilityComposerContextValue {
  const value = useContext(CapabilityComposerContext);
  if (!value) {
    throw new Error(
      "useCapabilityComposer must be used inside CapabilityComposerProvider",
    );
  }
  return value;
}

export function CapabilityComposerProvider({
  children,
  routing,
  initialAgentTag,
}: {
  children: ReactNode;
  routing?: AomiRoutingConfig;
  initialAgentTag?: AgentTagRequest;
}) {
  const { onAgentTargetSelect } = useControl();
  const threadContext = useThreadContext();
  const view = useChatView();
  const composerRuntime = useComposerRuntime();
  const normalizedRouting = useMemo(
    () => normalizeAomiRouting(routing),
    [routing],
  );
  if (normalizedRouting.error && process.env.NODE_ENV !== "production") {
    throw new Error(`[AomiWidget] ${normalizedRouting.error}`);
  }
  const currentControl = threadContext.getThreadMetadata(
    threadContext.currentThreadId,
  )?.control;
  const threadAgent = currentControl?.agent ?? null;
  const agent = routedAgent(normalizedRouting, threadAgent);
  const selectedAgent = useMemo(
    () => initialAgentTag ?? (agent ? { agent } : null),
    [agent, initialAgentTag],
  );
  const hintsEnabled = agent === null;
  const [mentions, setMentions] = useState<CapabilityMention[]>(
    () =>
      (view?.store.get(view.threadId)?.mentions ?? []) as CapabilityMention[],
  );

  useEffect(
    () =>
      composerRuntime.unstable_on("send", () => {
        // The runtime has already captured this turn's runConfig.
        setMentions(clearMentions);
      }),
    [composerRuntime],
  );
  const [capabilityPickerRequest, setCapabilityPickerRequest] = useState(0);

  const previousHints = useRef(hintsEnabled);
  const previousThread = useRef(threadContext.currentThreadId);
  useEffect(() => {
    if (
      previousHints.current !== hintsEnabled ||
      (!view && previousThread.current !== threadContext.currentThreadId)
    )
      setMentions(clearMentions);
    previousThread.current = threadContext.currentThreadId;
    previousHints.current = hintsEnabled;
  }, [hintsEnabled, view, threadContext.currentThreadId]);
  useEffect(() => {
    view?.store.patch(view.threadId, { mentions });
  }, [view, mentions]);

  // Offer the host's agent tag once, after the mount-time mention reset above.
  const [tagRequest, setTagRequest] = useState<
    (CapabilityMentionRequest & { scope?: string }) | null
  >(null);
  const agentTagKey = initialAgentTag ? initialAgentTag.agent : "";
  const offeredAgentTag = useRef("");
  useEffect(() => {
    if (!initialAgentTag || offeredAgentTag.current === agentTagKey) return;
    offeredAgentTag.current = agentTagKey;
    setTagRequest({ kind: "agent", id: initialAgentTag.agent });
  }, [agentTagKey, initialAgentTag]);
  // The Library's request is for this account's chat as it is now: one still
  // waiting for the catalog ends when either changes.
  const cache = useAomiDisplayCache();
  const frame = cache?.client;
  const scope = `${cache?.scope.account?.id ?? ""}:${threadContext.currentThreadId}`;
  if (tagRequest?.scope !== undefined && tagRequest.scope !== scope)
    setTagRequest(null);
  const threadId = threadContext.currentThreadId;
  useEffect(
    () =>
      frame &&
      onCapabilityMentionRequest(frame, (request) => {
        // A request for a new chat waits until that chat's composer is here.
        if (request.thread && request.thread !== threadId) return false;
        setTagRequest({ ...request, scope });
        return true;
      }),
    [frame, scope, threadId],
  );
  const consumeTagRequest = useCallback(() => setTagRequest(null), []);

  useEffect(() => {
    if (normalizedRouting.error || agent === threadAgent) return;
    onAgentTargetSelect(agent ? { agent } : {});
  }, [agent, normalizedRouting.error, onAgentTargetSelect, threadAgent]);

  const openCapabilityPicker = useCallback(() => {
    if (!hintsEnabled) return;
    setCapabilityPickerRequest((request) => request + 1);
  }, [hintsEnabled]);
  const consumeCapabilityPickerRequest = useCallback(() => {
    setCapabilityPickerRequest(0);
  }, []);

  const { addMention, retainMentions } = useMentionEdits(
    setMentions,
    hintsEnabled,
  );
  useHintRunConfig(hintsEnabled, mentions);

  const prepareSubmit = useCallback(
    (event: FormEvent<HTMLFormElement>) => {
      if (normalizedRouting.error) event.preventDefault();
    },
    [normalizedRouting.error],
  );

  const value = useMemo<CapabilityComposerContextValue>(
    () => ({
      mentions,
      selectedAgent,
      hintsEnabled,
      hostError: normalizedRouting.error,
      capabilityPickerRequest,
      tagRequest,
      consumeTagRequest,
      openCapabilityPicker,
      consumeCapabilityPickerRequest,
      addMention,
      retainMentions,
      prepareSubmit,
      allowAgentMentions: hintsEnabled,
    }),
    [
      addMention,
      capabilityPickerRequest,
      consumeCapabilityPickerRequest,
      consumeTagRequest,
      hintsEnabled,
      mentions,
      normalizedRouting.error,
      openCapabilityPicker,
      prepareSubmit,
      retainMentions,
      selectedAgent,
      tagRequest,
    ],
  );

  return (
    <CapabilityComposerContext.Provider value={value}>
      {children}
    </CapabilityComposerContext.Provider>
  );
}

// Keep one hint per identity in editor order. For A, A, B with the same
// visible label, two unique hints alone cannot identify the middle chip.
function orderedMentions(
  current: CapabilityMention[],
  keys: readonly string[],
) {
  const byKey = new Map(current.map((mention) => [mention.key, mention]));
  const groups = new Map<string, string[]>();
  const ordered = new Set<CapabilityMention>();
  for (const key of keys) {
    const item = byKey.get(key);
    if (!item) continue;
    ordered.add(item);
    if (item.kind !== "position" && item.kind !== "token") continue;
    const label = `${item.kind}:${item.label}`;
    const group = groups.get(label) ?? [];
    group.push(key);
    groups.set(label, group);
  }
  const positions = new Map<string, number[]>();
  for (const group of groups.values()) {
    const distinct = new Set(group).size;
    if (distinct < 2 || distinct === group.length) continue;
    group.forEach((key, index) => {
      const list = positions.get(key) ?? [];
      list.push(index + 1);
      positions.set(key, list);
    });
  }
  const next = [...ordered].map((item) => {
    const tagPositions = positions.get(item.key);
    return item.tagPositions?.join() === tagPositions?.join()
      ? item
      : { ...item, tagPositions };
  });
  return next.length === current.length &&
    next.every((item, i) => item === current[i])
    ? current
    : next;
}

function useMentionEdits(
  setMentions: Dispatch<SetStateAction<CapabilityMention[]>>,
  hintsEnabled: boolean,
) {
  // The editor owns individual occurrences. Keep one model hint per key
  // until the last occurrence is removed.
  const addMention = useCallback(
    (mention: CapabilityMention) => {
      if (!hintsEnabled) return;
      setMentions((current) =>
        current.some((item) => item.key === mention.key)
          ? current
          : [...current, mention],
      );
    },
    [hintsEnabled, setMentions],
  );
  const retainMentions = useCallback(
    (keys: readonly string[]) =>
      setMentions((current) => orderedMentions(current, keys)),
    [setMentions],
  );
  return { addMention, retainMentions };
}

// The same empty list keeps the composer context unchanged across sends.
const clearMentions = (current: CapabilityMention[]) =>
  current.length === 0 ? current : [];

/**
 * Puts the mentions' model hints on the composer's next send. An edit always
 * states its own (even none), so a tag removed while editing stays removed.
 */
function useHintRunConfig(
  hintsEnabled: boolean,
  mentions: readonly CapabilityMention[],
  edit = false,
) {
  const composerRuntime = useComposerRuntime();
  const { wallets } = useOptionalPortfolio() ?? {};
  useEffect(() => {
    const current = composerRuntime.getState().runConfig;
    const custom = { ...(current.custom ?? {}) };
    // A draft can outlive a linked wallet. Never elevate a watch-only selection.
    const currentMentions = expandPositions(mentions).map((mention) => {
      if (mention.kind === "token" && mention.holdings) {
        return {
          ...mention,
          holdings: mention.holdings.map((holding) => {
            if (holding.ownership === "watched") return holding;
            const address = holding.wallet;
            const wallet = walletOf(address, wallets ?? []);
            return isControlled({ wallet, address })
              ? holding
              : { ...holding, ownership: "watched" as const };
          }),
        };
      }
      if (mention.kind !== "position" || mention.ownership !== "controlled")
        return mention;
      // A reopened chat may not have loaded the portfolio yet. The last
      // component of a position key is its holder, as checked by the server.
      const address = holder(mention.id);
      const wallet = walletOf(address, wallets ?? []);
      return isControlled({ wallet, address })
        ? mention
        : { ...mention, ownership: "watched" as const };
    });
    const payload = hintsEnabled
      ? (capabilityHintPayload(currentMentions) ??
        (edit ? { capabilities: [] } : undefined))
      : undefined;
    if (payload) custom.aomiCapabilityHints = payload;
    else delete custom.aomiCapabilityHints;
    composerRuntime.setRunConfig({ ...current, custom });
  }, [composerRuntime, edit, hintsEnabled, mentions, wallets]);
}

const noop = () => {};

/**
 * An edit box's own mentions under the thread composer's routing. The thread
 * composer's picker and tag requests stay with the thread composer.
 */
export function EditCapabilityComposerProvider({
  children,
}: {
  children: ReactNode;
}) {
  const thread = useCapabilityComposer();
  const [mentions, setMentions] = useState<CapabilityMention[]>([]);
  const { addMention, retainMentions } = useMentionEdits(
    setMentions,
    thread.hintsEnabled,
  );
  useHintRunConfig(thread.hintsEnabled, mentions, true);
  const value = useMemo<CapabilityComposerContextValue>(
    () => ({
      ...thread,
      mentions,
      addMention,
      retainMentions,
      capabilityPickerRequest: 0,
      tagRequest: null,
      consumeTagRequest: noop,
      openCapabilityPicker: noop,
      consumeCapabilityPickerRequest: noop,
    }),
    [addMention, mentions, retainMentions, thread],
  );
  return (
    <CapabilityComposerContext.Provider value={value}>
      {children}
    </CapabilityComposerContext.Provider>
  );
}
