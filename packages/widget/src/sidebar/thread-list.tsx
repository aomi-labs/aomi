"use client";

import { cn } from "@/lib/cn";
import {
  Fragment,
  useContext,
  type FC,
  type RefObject,
  type PointerEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ThreadListItemPrimitive,
  ThreadListItemRuntimeProvider,
  useAssistantRuntime,
  ThreadListPrimitive,
  useThreadList,
  useThreadListItem,
} from "@assistant-ui/react";
import {
  ArchiveIcon,
  FlowArrowIcon,
  ChartPieSliceIcon,
  CheckIcon,
  ClockIcon,
  DotsThreeIcon,
  type IconComponent,
  PencilSimpleIcon,
  PlugIcon,
  PlusIcon,
  TerminalIcon,
  XIcon,
} from "@/icons/ui-icons";
import type { ThreadOrigin } from "@aomi-labs/client";

import { useOptionalAomiRuntime } from "@aomi-labs/react";
import { ScheduledContext } from "@/scheduled/frame";
import { Button } from "@/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/ui/popover";
import { useOptionalSidebar } from "@/ui/sidebar";
import { testIds } from "@/test-ids";
import { useOptionalPortfolio } from "@/portfolio/portfolio-context";
import { useFrameNavigation, type AomiPage } from "@/frame/navigation";
import { useAomiWalletKit } from "@/wallet/context";
import {
  sidebarNewClass,
  sidebarGroupLabelClass,
  sidebarRowClass,
} from "@/ui/aomi/sidebar-recipes";

function useSidebarNavigation() {
  const sidebar = useOptionalSidebar();
  const { page, navigate } = useFrameNavigation();
  function go(next: AomiPage) {
    navigate(next);
    if (sidebar?.isMobile) sidebar.setOpenMobile(false);
  }
  return { page, go };
}

export { sidebarRowClass };

// New chat, Workflows and Portfolio stay put; only the threads scroll, with
// the same edge fades as the To sign well. A guest sees only New chat.
export const ThreadList: FC = () => {
  const walletKit = useAomiWalletKit();
  const signedIn = Boolean(walletKit.accountUser) && !walletKit.accountGuest;
  const scroller = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ top: false, bottom: false });
  const measure = () => {
    const el = scroller.current;
    if (!el) return;
    const top = el.scrollTop > 2;
    const bottom = el.scrollHeight - el.clientHeight - el.scrollTop > 2;
    setEdges((now) =>
      now.top === top && now.bottom === bottom ? now : { top, bottom },
    );
  };
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    measure();
    if (typeof ResizeObserver === "undefined") return;
    // Threads arrive, get archived and the sidebar resizes.
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    return () => observer.disconnect();
  }, []);
  const fade =
    "from-aomi-well duration-base pointer-events-none absolute inset-x-0 z-10 to-transparent transition-opacity motion-reduce:transition-none";
  return (
    <ThreadListPrimitive.Root
      data-testid={testIds.threadList}
      className="aui-root aui-thread-list-root flex min-h-0 w-full flex-1 list-none flex-col items-stretch"
    >
      <div className="flex flex-col gap-0.5 px-2">
        <ThreadListNew />
        {signedIn && <ScheduledRow />}
        {signedIn && <PortfolioRow />}
      </div>
      <div className="relative flex min-h-0 flex-1 flex-col">
        <div
          ref={scroller}
          onScroll={measure}
          className="aui-thread-list-scroll aomi-scroll-hidden min-h-0 flex-1 overflow-y-auto overscroll-contain"
        >
          <div className="flex flex-col gap-0.5 px-2 pb-2">
            <ThreadListItems />
          </div>
        </div>
        <div
          aria-hidden="true"
          data-scroll-fade="top"
          className={cn(
            fade,
            "top-0 h-6 bg-gradient-to-b",
            edges.top ? "opacity-100" : "opacity-0",
          )}
        />
        <div
          aria-hidden="true"
          data-scroll-fade="bottom"
          className={cn(
            fade,
            "bottom-0 h-10 bg-gradient-to-t",
            edges.bottom ? "opacity-100" : "opacity-0",
          )}
        />
      </div>
    </ThreadListPrimitive.Root>
  );
};

const ThreadListNew: FC = () => {
  const { go } = useSidebarNavigation();
  return (
    <ThreadListPrimitive.New asChild>
      <button
        type="button"
        data-testid={testIds.newChat}
        onClick={() => go({ name: "chat" })}
        className={cn(
          "aui-thread-list-new",
          sidebarNewClass,
          "max-md:type-body max-md:h-11",
        )}
      >
        <PlusIcon className="size-4" />
        New chat
      </button>
    </ThreadListPrimitive.New>
  );
};

const ScheduledRow: FC = () => {
  const { page, go } = useSidebarNavigation();
  const scheduled = useContext(ScheduledContext);
  if (!scheduled) return null;
  return (
    <button
      type="button"
      className={cn(sidebarNewClass, "max-md:type-body max-md:h-11")}
      data-active={page.name === "workflows" ? "true" : undefined}
      aria-current={page.name === "workflows" ? "page" : undefined}
      onClick={() => go({ name: "workflows" })}
    >
      <FlowArrowIcon className="size-4" /> Workflows
      {scheduled.unread && (
        <span
          role="img"
          aria-label="New report"
          className="bg-aomi-fg ml-auto size-2 rounded-full"
        />
      )}
    </button>
  );
};

const PortfolioRow: FC = () => {
  const { page, go } = useSidebarNavigation();
  const portfolio = useOptionalPortfolio();
  if (!portfolio) return null;
  return (
    <button
      type="button"
      data-testid={testIds.portfolioNav}
      data-active={page.name === "portfolio" ? "true" : undefined}
      aria-current={page.name === "portfolio" ? "page" : undefined}
      onClick={() => go({ name: "portfolio" })}
      className={cn(sidebarNewClass, "max-md:type-body max-md:h-11")}
    >
      <ChartPieSliceIcon className="size-4" />
      Portfolio
    </button>
  );
};

const DAY_MS = 24 * 60 * 60 * 1000;

/** "Today", "Yesterday", "Previous 7 days", … from a thread's last activity. */
function recencyGroup(lastActiveAt: string | number | undefined, now: Date) {
  // The sessions API sends Unix seconds; locally created threads carry an ISO
  // string. Anything below 1e12 is seconds (1e12 ms is still 2001).
  const at =
    typeof lastActiveAt === "number"
      ? lastActiveAt < 1e12
        ? lastActiveAt * 1000
        : lastActiveAt
      : Date.parse(lastActiveAt ?? "");
  if (!Number.isFinite(at)) return "Recent";
  const startOfToday = new Date(now).setHours(0, 0, 0, 0);
  if (at >= startOfToday) return "Today";
  if (at >= startOfToday - DAY_MS) return "Yesterday";
  if (at >= startOfToday - 7 * DAY_MS) return "Previous 7 days";
  if (at >= startOfToday - 30 * DAY_MS) return "Previous 30 days";
  return "Older";
}

const ThreadListItems: FC = () => {
  const threadIds = useThreadList((t) => t.threadIds);
  const runtime = useOptionalAomiRuntime();
  const metadata = runtime?.threadMetadata;

  // Rows arrive newest first; a label starts each run of the same recency.
  const groups = useMemo(() => {
    const now = new Date();
    return threadIds.map((id) =>
      recencyGroup(metadata?.get(id)?.lastActiveAt, now),
    );
  }, [threadIds, metadata]);

  // Bind subscribers to ids: archiving removes a regular-list index before
  // its old row can unmount, so an index-bound subscriber can look up undefined.
  return threadIds.map((id, index) => (
    <Fragment key={id}>
      {groups[index] !== groups[index - 1] ? (
        <span
          className={cn(
            sidebarGroupLabelClass,
            "aui-thread-list-separator flex items-center gap-2.5 pr-2.5 text-left",
            "pt-6",
          )}
        >
          {groups[index]}
        </span>
      ) : null}
      <ThreadListRow id={id} />
    </Fragment>
  ));
};

const ThreadListRow: FC<{ id: string }> = ({ id }) => {
  const assistant = useAssistantRuntime();
  const runtime = useMemo(
    () => assistant.threads.getItemById(id),
    [assistant, id],
  );
  return (
    <ThreadListItemRuntimeProvider runtime={runtime}>
      <ThreadListItem />
    </ThreadListItemRuntimeProvider>
  );
};

const ThreadListItem: FC = () => {
  const thread = useThreadListItem();
  const { page, go } = useSidebarNavigation();
  const runtime = useOptionalAomiRuntime();
  const saved = runtime?.isRemoteThread?.(thread.id) !== false;
  const metadata = runtime?.getThreadMetadata(thread.id);
  const [menuOpen, setMenuOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const optionsRef = useRef<HTMLButtonElement>(null);
  const wasEditing = useRef(false);
  useEffect(() => {
    if (editing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    } else if (wasEditing.current) {
      optionsRef.current?.focus();
    }
    wasEditing.current = editing;
  }, [editing]);
  const startRename = () => {
    setTitle(thread.title ?? "New Chat");
    setError(null);
    setMenuOpen(false);
    setEditing(true);
  };
  const saveRename = async () => {
    const normalized = title.trim();
    if (saving || !runtime || !normalized) return;
    setSaving(true);
    setEditing(false);
    setError(null);
    try {
      await runtime.renameThread(thread.id, normalized);
      setEditing(false);
    } catch {
      setEditing(true);
      setError("Couldn't rename this chat. Try again.");
    } finally {
      setSaving(false);
    }
  };
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancelClose = () => {
    if (closeTimer.current) {
      clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
  };
  // Grace delay so the pointer can travel the small gap from the button to the
  // portaled menu without the row's mouseleave closing it first.
  const scheduleClose = (event: PointerEvent<HTMLElement>) => {
    cancelClose();
    // Touch produces compatibility mouse events while a portaled menu opens.
    // Only a real hover-capable mouse should start the hover-close grace timer.
    if (
      event.pointerType !== "mouse" ||
      !event.currentTarget.ownerDocument.defaultView?.matchMedia(
        "(any-hover: hover)",
      ).matches
    )
      return;
    closeTimer.current = setTimeout(() => setMenuOpen(false), 120);
  };
  useEffect(() => cancelClose, []);

  return (
    <ThreadListItemPrimitive.Root
      {...(page.name !== "chat"
        ? { "data-active": undefined, "aria-current": undefined }
        : {})}
      data-thread-id={thread.id}
      data-awaiting-approval={
        metadata?.awaitingApproval?.length ? "" : undefined
      }
      data-testid={testIds.threadItem}
      className={cn(
        "aui-thread-list-item group/thread flex w-full min-w-0 flex-wrap items-center pr-2",
        sidebarRowClass,
      )}
      onPointerEnter={cancelClose}
      onPointerLeave={scheduleClose}
    >
      {editing ? (
        <form
          className="flex w-full min-w-0 items-center gap-1 py-1.5 pl-3"
          onClick={(event) => event.stopPropagation()}
          onSubmit={(event) => {
            event.preventDefault();
            void saveRename();
          }}
        >
          <input
            ref={inputRef}
            aria-label="Chat title"
            value={title}
            disabled={saving}
            maxLength={120}
            aria-invalid={Boolean(error)}
            onChange={(event) => setTitle(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape" && !saving) {
                event.preventDefault();
                setEditing(false);
              }
            }}
            className="border-aomi-border bg-aomi-bg text-aomi-fg focus-visible:ring-aomi-ring rounded-control type-row min-w-0 flex-1 border px-2 py-1 font-normal outline-none focus-visible:ring-1"
          />
          <Button
            type="submit"
            variant="ghost"
            size="icon"
            className="size-7 shrink-0"
            aria-label={saving ? "Saving chat title" : "Save chat title"}
            aria-busy={saving}
            disabled={saving || !title.trim()}
          >
            <CheckIcon className="size-3.5" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-7 shrink-0"
            aria-label="Cancel rename"
            disabled={saving}
            onClick={() => setEditing(false)}
          >
            <XIcon className="size-3.5" />
          </Button>
        </form>
      ) : (
        <>
          <ThreadListItemPrimitive.Trigger
            onClick={() => go({ name: "chat", thread: thread.id })}
            className="aui-thread-list-item-trigger relative flex min-w-0 flex-1 items-center gap-2 md:h-8 pr-1 pl-9 text-start max-md:py-2.5"
          >
            {/* The dot pulses while Aomi works and stays still for pending
                signatures or approvals. Idle chats have no dot. It sits in the icon
                column, so titles line up with New chat above. */}
            <span
              aria-hidden="true"
              className="aui-thread-status absolute top-1/2 left-[17px] size-1.5 -translate-y-1/2 rounded-full opacity-0 group-data-active/thread:opacity-100"
            />
            <span className="absolute left-3 grid size-4 place-items-center">
              <ThreadOriginBadge origin={metadata?.origin} />
            </span>
            <ThreadListItemTitle />
          </ThreadListItemPrimitive.Trigger>
          <ThreadListItemMenu
            open={menuOpen}
            onOpenChange={setMenuOpen}
            onContentPointerEnter={cancelClose}
            onContentPointerLeave={scheduleClose}
            onRename={runtime && saved ? startRename : undefined}
            saved={saved}
            triggerRef={optionsRef}
          />
        </>
      )}
      {editing && error && (
        <p role="alert" className="text-destructive type-meta w-full px-3 pb-2">
          {error}
        </p>
      )}
    </ThreadListItemPrimitive.Root>
  );
};

const ORIGIN_BADGES: Partial<
  Record<
    ThreadOrigin,
    { icon: IconComponent; label: string; className?: string }
  >
> = {
  cron: { icon: ClockIcon, label: "Schedule" },
  // Phosphor draws the plug on a diagonal; turn it upright.
  mcp: { icon: PlugIcon, label: "Started over MCP", className: "-rotate-45" },
  api: {
    icon: PlugIcon,
    label: "Started over the API",
    className: "-rotate-45",
  },
  cli: { icon: TerminalIcon, label: "Started from the CLI" },
  sdk: { icon: TerminalIcon, label: "Started from the SDK" },
};

/** Where a chat came from, when it is not this chat UI. Portal and widget
 * chats show nothing. */
export const ThreadOriginBadge: FC<{ origin?: ThreadOrigin }> = ({
  origin,
}) => {
  const badge = origin && ORIGIN_BADGES[origin];
  if (!badge) return null;
  const Icon = badge.icon;
  return (
    <Icon
      role="img"
      aria-label={badge.label}
      data-origin={origin}
      className={cn(
        "aui-thread-origin text-aomi-muted size-3.5 shrink-0 transition-colors",
        badge.className,
      )}
    >
      <title>{badge.label}</title>
    </Icon>
  );
};

const ThreadListItemTitle: FC = () => {
  const title = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const box = title.current;
    if (!box || !box.firstElementChild) return;
    // The menu changes the available width. A rename or font load changes
    // the intrinsic width, even when the row itself stays the same size.
    const observer = new ResizeObserver(() => {
      box.style.maskImage = box.scrollWidth > box.clientWidth
        ? "linear-gradient(to right, black calc(100% - 24px), transparent)"
        : "";
    });
    observer.observe(box);
    observer.observe(box.firstElementChild);
    return () => observer.disconnect();
  }, []);
  return (
    <span
      ref={title}
      data-testid={testIds.threadItemTitle}
      className="aui-thread-list-item-title text-aomi-fg type-row max-md:type-body block min-w-0 flex-1 overflow-hidden whitespace-nowrap font-normal transition-colors group-data-active/thread:font-medium"
    >
      <span className="inline-block"><ThreadListItemPrimitive.Title fallback="New Chat" /></span>
    </span>
  );
};

const ThreadListItemMenu: FC<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onContentPointerEnter: () => void;
  onContentPointerLeave: (event: PointerEvent<HTMLDivElement>) => void;
  onRename?: () => void;
  triggerRef?: RefObject<HTMLButtonElement | null>;
  saved?: boolean;
}> = ({
  open,
  onOpenChange,
  onContentPointerEnter,
  onContentPointerLeave,
  onRename,
  triggerRef,
  saved = true,
}) => {
  // Collapsed to zero width by default so the title uses the full row; on row
  // hover / keyboard focus (scoped to *this* row via the named group) it
  // expands and the title fades only if it overflows. Named group so an
  // ancestor `.group` in a host agent can't reveal every row at once. Pinned
  // open while the menu is showing, since the cursor leaves the row for the
  // portaled popover. Touch devices reveal the control without a hover gesture.
  const revealClass = open
    ? "w-7 opacity-100"
    : "w-0 opacity-0 group-hover/thread:w-7 group-hover/thread:opacity-100 group-focus-within/thread:w-7 group-focus-within/thread:opacity-100 [@media(hover:none)]:w-7 [@media(hover:none)]:opacity-100";

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <Button
          ref={triggerRef}
          className={cn(
            "aui-thread-list-item-menu-trigger text-aomi-muted hover:bg-aomi-surface rounded-full h-7 shrink-0 overflow-hidden transition-all max-md:h-9",
            revealClass,
          )}
          variant="ghost"
          size="icon"
          aria-label="Chat options"
          data-testid={testIds.threadItemMenu}
          onClick={(event) => {
            // Only stop the row's click — do NOT preventDefault, or Radix's
            // PopoverTrigger will skip its own open/close toggle.
            event.stopPropagation();
          }}
        >
          <DotsThreeIcon className="size-4" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        side="bottom"
        sideOffset={6}
        alignOffset={0}
        className="aui-thread-list-item-menu-content w-44 p-1.5"
        onClick={(event) => event.stopPropagation()}
        onPointerEnter={onContentPointerEnter}
        onPointerLeave={onContentPointerLeave}
      >
        {onRename && (
          <button
            type="button"
            disabled={!saved}
            className="aui-thread-list-item-menu-item text-aomi-fg aomi-menu-row type-control flex w-full items-center gap-2.5 px-2.5 py-2 text-start font-medium transition-colors outline-none"
            data-testid={testIds.rename}
            onClick={onRename}
          >
            <PencilSimpleIcon className="text-aomi-muted size-4" />
            Rename
          </button>
        )}
        {onRename ? (
          <div role="separator" className="bg-aomi-border mx-1 my-1 h-px" />
        ) : null}
        <ThreadListItemPrimitive.Archive asChild>
          <button
            type="button"
            disabled={!saved}
            data-testid={testIds.archive}
            className="aui-thread-list-item-menu-item text-aomi-danger aomi-menu-row type-control flex w-full items-center gap-2.5 px-2.5 py-2 text-start font-medium transition-colors outline-none"
            onClick={(event) => {
              event.stopPropagation();
              onOpenChange(false);
            }}
          >
            <ArchiveIcon className="text-aomi-danger size-4" />
            Archive
          </button>
        </ThreadListItemPrimitive.Archive>
      </PopoverContent>
    </Popover>
  );
};
