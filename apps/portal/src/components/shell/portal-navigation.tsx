import { useCallback, useEffect, useLayoutEffect, useMemo } from "react";
import { useMatches, useParams, useRouter } from "@tanstack/react-router";
import type {
  AomiPage,
  WorkflowsTab,
} from "@aomi-labs/widget/host-composition";
import { useAomiRuntime } from "@aomi-labs/react";

/** The page the URL names. The route tree is the only list of pages. */
export function usePortalPage(): AomiPage {
  const route = useMatches({ select: (matches) => matches.at(-1)?.routeId });
  const { thread, tab, id } = useParams({ strict: false });
  return useMemo(() => {
    if (route === "/_app/portfolio") return { name: "portfolio" };
    if (route === "/_app/workflows/{-$tab}/{-$id}")
      return { name: "workflows", tab: tab as WorkflowsTab | undefined, id };
    return { name: "chat", thread };
  }, [route, thread, tab, id]);
}

/** Goes to a page and keeps the query, such as `?agent=`. */
export function useGoToPage() {
  const router = useRouter();
  return useCallback(
    (page: AomiPage, replace = false) => {
      const options = { search: true, replace } as const;
      if (page.name === "portfolio")
        void router.navigate({ to: "/portfolio", ...options });
      else if (page.name === "workflows")
        void router.navigate({
          to: "/workflows/{-$tab}/{-$id}",
          params: { tab: page.tab, id: page.id },
          ...options,
        });
      else if (page.thread)
        void router.navigate({
          to: "/chat/$thread",
          params: { thread: page.thread },
          ...options,
        });
      else void router.navigate({ to: "/", ...options });
    },
    [router],
  );
}

/** Changes query keys in place; `undefined` drops one. */
export function useSetSearch() {
  const router = useRouter();
  return useCallback(
    (change: Record<string, string | undefined>) =>
      void router.navigate({
        to: ".",
        search: (last: object) => ({ ...last, ...change }),
        replace: true,
      }),
    [router],
  );
}

/** The chat a path names, `null` for New chat, `undefined` for another page. */
function chatIn(path: string) {
  if (path === "/") return null;
  const id = /^\/chat\/([^/]+)\/?$/.exec(path)?.[1];
  return id && decodeURIComponent(id);
}

/** `undefined` until the URL's chat has been read, then the chat that is open. */
export type OpenedChat = string | null | undefined;

/**
 * Pages come straight from the URL. The open chat is runtime state, so this
 * opens the chat the URL names and, once a new chat is saved or the open one
 * is archived, puts that back in the URL.
 */
export function ChatUrl({
  page,
  ready,
  opened,
  onOpened,
}: {
  page: AomiPage;
  /** The account is known, so its chats can be checked. */
  ready: boolean;
  opened: OpenedChat;
  onOpened: (chat: string | null) => void;
}) {
  const {
    currentThreadId,
    selectThread,
    createThread,
    threadMetadata,
    getThreadMetadata,
    threadListLoading,
    threadListRevalidating,
    threadListError,
    showNotification,
    events,
    isRemoteThread,
    prefetchThread,
  } = useAomiRuntime();
  const router = useRouter();
  const go = useGoToPage();
  const listLoading = threadListRevalidating ?? threadListLoading;
  const thread = page.name === "chat" ? (page.thread ?? null) : undefined;

  useLayoutEffect(() => {
    if (thread && thread === currentThreadId) onOpened(thread);
  }, [thread, currentThreadId, onOpened]);

  // The chat's history loads while the list that validates it does.
  useEffect(() => {
    if (ready && thread && opened !== thread) prefetchThread?.(thread);
  }, [ready, thread, opened, prefetchThread]);

  useEffect(() => {
    // The router renders a moment after the URL changes. Wait for it.
    if (
      thread === undefined ||
      chatIn(router.history.location.pathname) !== thread
    )
      return;
    if (opened !== thread) {
      if (thread === null) {
        // The first composer is already empty.
        if (opened === undefined) return onOpened(null);
        if (!ready || listLoading || threadListError) return;
        if (isRemoteThread?.(currentThreadId) ?? events.length > 0)
          void createThread();
        return onOpened(null);
      }
      if (!ready || threadListError) return;
      // The list can publish its store before this render's map catches up. A
      // chat opens as soon as any list page has it; only "unavailable" needs
      // every page.
      const metadata = getThreadMetadata(thread);
      if (metadata && metadata.status !== "archived") {
        if (thread !== currentThreadId) selectThread(thread);
        return;
      }
      if (listLoading) return;
      showNotification({
        type: "error",
        title: "Conversation unavailable",
        message:
          "This chat may have been archived or belongs to another account. Start a new chat or choose one from Recent.",
      });
      go({ name: "chat" }, true);
      void createThread();
      return;
    }
    if (!ready || listLoading) return;
    const metadata = getThreadMetadata(currentThreadId);
    const saved =
      metadata &&
      metadata.status !== "archived" &&
      (isRemoteThread?.(currentThreadId) ?? metadata.title !== "New Chat")
        ? currentThreadId
        : null;
    if (saved === thread) return;
    onOpened(saved);
    go({ name: "chat", thread: saved ?? undefined }, true);
  }, [
    ready,
    thread,
    opened,
    onOpened,
    go,
    router,
    currentThreadId,
    createThread,
    selectThread,
    threadMetadata,
    getThreadMetadata,
    listLoading,
    threadListError,
    showNotification,
    events,
    isRemoteThread,
  ]);
  return null;
}
