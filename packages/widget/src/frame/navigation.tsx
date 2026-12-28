"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useOptionalAomiRuntime } from "@aomi-labs/react";

export type WorkflowsTab = "saved" | "schedules" | "runs";

/** What the frame's main area shows. A host can keep it in its URL. */
export type AomiPage =
  /** `thread` is the saved chat the person picked. Without one it is New chat. */
  | { name: "chat"; thread?: string }
  | { name: "portfolio" }
  /** `wallet` shows that agent wallet's rules only. */
  | { name: "rules"; wallet?: string }
  /** `id` opens that workflow (`<id>` or `<id>@<version>`), schedule or run. */
  | { name: "workflows"; tab?: WorkflowsTab; id?: string };

type Navigation = { page: AomiPage; navigate: (page: AomiPage) => void };

const CHAT: AomiPage = { name: "chat" };
const FrameNavigation = createContext<Navigation>({
  page: CHAT,
  navigate: () => {},
});

export const useFrameNavigation = () => useContext(FrameNavigation);

/**
 * The one place that knows the open page. A host that passes `page` owns it;
 * otherwise it lives here and a change of chat leaves the page.
 */
export function FrameNavigationProvider({
  page: controlled,
  onPageChange,
  children,
}: {
  page?: AomiPage;
  onPageChange?: (page: AomiPage) => void;
  children: ReactNode;
}) {
  const thread = useOptionalAomiRuntime()?.currentThreadId;
  const [own, setOwn] = useState<{ page: AomiPage; thread?: string }>({
    page: CHAT,
  });
  const page = controlled ?? (own.thread === thread ? own.page : CHAT);
  const navigate = useCallback(
    (next: AomiPage) => {
      setOwn({ page: next, thread });
      onPageChange?.(next);
    },
    [onPageChange, thread],
  );
  const value = useMemo(() => ({ page, navigate }), [page, navigate]);
  return (
    <FrameNavigation.Provider value={value}>
      {children}
    </FrameNavigation.Provider>
  );
}
