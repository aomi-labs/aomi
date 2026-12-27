import { useCallback, useEffect, useLayoutEffect, useMemo } from "react";
import { useMatches, useParams, useRouter } from "@tanstack/react-router";
import {
  AomiButton,
  type AomiPage,
  type WorkflowsTab,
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
    (page: AomiPage, replace = false, onboarding?: "0" | "1") => {
      const options = {
        search:
          onboarding === undefined
            ? true
            : (last: object) => ({ ...last, onboarding }),
        replace,
      } as const;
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
  guided,
  adopting,
  opened,
  onOpened,
}: {
  page: AomiPage;
  /** The account is known, so its chats can be checked. */
  ready: boolean;
  guided?: boolean;
  adopting?: boolean;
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
    refreshAccountData,
    showNotification,
    events,
    isRemoteThread,
    prefetchThread,
  } = useAomiRuntime();
  const router = useRouter();
  const go = useGoToPage();
  const listLoading = threadListRevalidating ?? threadListLoading;
  const thread = page.name === "chat" ? (page.thread ?? null) : undefined;

  // A local guest id or cached title cannot prove adoption by the user.
  const verified =
    !adopting ||
    !thread ||
    Boolean(isRemoteThread?.(thread) && !listLoading && !threadListError);
  useLayoutEffect(() => {
    if (
      ready &&
      verified &&
      thread &&
      thread !== opened &&
      thread === currentThreadId
    )
      onOpened(thread);
  }, [ready, verified, thread, opened, currentThreadId, onOpened]);

  // The chat's history loads while the list that validates it does.
  useEffect(() => {
    if (ready && verified && thread && opened !== thread)
      prefetchThread?.(thread);
  }, [ready, verified, thread, opened, prefetchThread]);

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
      if (!ready) return;
      // The list can publish its store before this render's map catches up. A
      // chat opens as soon as any list page has it; only "unavailable" needs
      // every page.
      const metadata = getThreadMetadata(thread);
      if (verified && metadata && metadata.status !== "archived") {
        if (thread !== currentThreadId) selectThread(thread);
        return;
      }
      if (listLoading || threadListError) return;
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
    go(
      { name: "chat", thread: saved ?? undefined },
      true,
      saved && guided ? "1" : undefined,
    );
  }, [
    ready,
    guided,
    verified,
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
  if (adopting && threadListError && !listLoading)
    return (
      <div role="alert">
        Could not verify this conversation.{" "}
        <AomiButton onClick={refreshAccountData}>Retry</AomiButton>
      </div>
    );
  return null;
}
