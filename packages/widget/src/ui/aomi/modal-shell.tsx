"use client";

import { cn } from "@/lib/cn";
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  type ComponentType,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
} from "react";
import { createPortal } from "react-dom";
import { CaretLeftIcon, XIcon } from "@/icons/ui-icons";

import { ModalBackdrop } from "@/ui/modal-backdrop";
import { RowCaret } from "./action-row";
import { LoadingLine } from "./loading-pane";
import { liftIn, LiftOut, Marker, MarkerGroup } from "./motion";

type IconComponent = ComponentType<{ className?: string }>;

/**
 * The full-frame directory modal shared by Library and Settings: backdrop,
 * shell (radius, border, shadow, fixed 1000×620 geometry, or 1120×700 when
 * `wide`), the round close button, and a sidebar | content grid. `inspector`
 * adds Library's fixed 380px third column. Children are the grid cells — usually a
 * `ModalSidebar` followed by the content column.
 *
 * Below md the shell is a full-screen page: no radius, border or margin, and
 * it keeps clear of the host's safe areas (`--aomi-safe-top`,
 * `--aomi-safe-bottom`; a host that draws under the status bar sets them).
 */
export function ModalShell({
  labelledBy,
  dismissLabel,
  closeLabel,
  onClose,
  wide = false,
  inspector = false,
  children,
}: {
  /** Id of the element naming the dialog (normally the `ModalSidebar` title). */
  labelledBy: string;
  /** Accessible name of the backdrop, e.g. "Dismiss settings". */
  dismissLabel: string;
  /** Accessible name of the close button, e.g. "Close settings". */
  closeLabel: string;
  onClose: () => void;
  /** Library's larger frame, which leaves room for its detail panel. */
  wide?: boolean;
  inspector?: boolean;
  children: ReactNode;
}) {
  const card = useRef<HTMLDivElement>(null);
  // Focus moves into the window when it opens and back to its opener when it
  // closes, so the keyboard never lands behind the backdrop.
  useEffect(() => {
    const opener = document.activeElement;
    card.current?.focus({ preventScroll: true });
    return () => {
      if (opener instanceof HTMLElement && opener.isConnected)
        opener.focus({ preventScroll: true });
    };
  }, []);
  const keepFocus = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Tab" || !card.current) return;
    // Menus and dialogs opened from here live outside the card.
    if (!card.current.contains(event.target as Node)) return;
    const stops = [
      ...card.current.querySelectorAll<HTMLElement>(
        "a[href], button, input, select, textarea, [tabindex]",
      ),
    ].filter(
      (el) =>
        el.tabIndex >= 0 && !el.matches(":disabled") && el.checkVisibility(),
    );
    const [first, last] = [stops[0], stops.at(-1)];
    const edge = event.shiftKey ? first : last;
    if (
      event.target === edge ||
      (event.shiftKey && event.target === card.current)
    ) {
      event.preventDefault();
      (event.shiftKey ? last : first)?.focus();
    }
  };
  return (
    // The window layer: dialogs, sheets and menus opened from inside take the
    // higher modal and popover layers, so they land above it and its backdrop.
    <div className="z-window absolute inset-0 flex items-center justify-center">
      <ModalBackdrop aria-label={dismissLabel} onClick={onClose} />
      <div
        ref={card}
        data-lift=""
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        onKeyDown={keepFocus}
        aria-labelledby={labelledBy}
        className={cn(
          "border-aomi-border bg-aomi-raised text-aomi-fg relative h-full w-full overflow-hidden outline-none [--aomi-surface-under:var(--aomi-raised)]",
          liftIn,
          "max-md:pt-[var(--aomi-safe-top,0px)] max-md:pb-[var(--aomi-safe-bottom,0px)]",
          "md:rounded-shell md:shadow-modal md:max-h-[92%] md:max-w-[96%] md:border",
          wide ? "md:h-[700px] md:w-[1120px]" : "md:h-[620px] md:w-[1000px]",
        )}
      >
        <ModalCloseButton
          label={closeLabel}
          onClick={onClose}
          /* z-20: local stacking, the close button above the modal's columns. */
          className="absolute top-[calc(var(--aomi-safe-top,0px)+0.625rem)] right-3 z-20 max-md:size-10 md:top-[23px] md:right-4 max-md:[&>svg]:size-5"
        />
        <div
          className={cn(
            "grid h-full min-h-0 grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)] md:grid-rows-1",
            inspector
              ? "md:grid-cols-[200px_minmax(0,1fr)_380px]"
              : wide
                ? "md:grid-cols-[200px_minmax(0,1fr)]"
                : "md:grid-cols-[185px_minmax(0,1fr)]",
          )}
        >
          {children}
        </div>
      </div>
      <LiftOut />
    </div>
  );
}

/** The round close control. `ModalShell` already places one top-right. */
export function ModalCloseButton({
  label,
  onClick,
  className,
}: {
  label: string;
  onClick: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className={cn(
        "text-aomi-muted hover:bg-aomi-hover hover:text-aomi-fg flex size-7 shrink-0 items-center justify-center rounded-full transition-colors",
        className,
      )}
    >
      <XIcon className="size-3.5" />
    </button>
  );
}

/**
 * Left column: the modal's name (the dialog's label, so give it `titleId`)
 * above one or more `ModalNav`s. The name is small: the title is the open
 * section's. Stacks above the content on mobile, where it is the title.
 */
export function ModalSidebar({
  title,
  titleId,
  className,
  children,
}: {
  title: string;
  titleId: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <aside
      className={cn(
        "border-aomi-border bg-aomi-bg min-h-0 min-w-0 border-b px-0 pt-1.5 pb-2.5 md:overflow-y-auto md:border-r md:border-b-0 md:p-3",
        className,
      )}
    >
      <h1
        id={titleId}
        className="max-md:type-title-page md:type-meta md:text-aomi-muted px-4 py-2.5 pr-14 md:px-2.5 md:pt-3.5 md:pr-2.5 md:pb-1 md:font-medium"
      >
        {title}
      </h1>
      {children}
    </aside>
  );
}

/**
 * A labelled list of `ModalNavItem`s: a row on mobile that scrolls edge to
 * edge under a fade, a column from md. `opens`: on mobile it is the whole
 * page, and each item opens its own (`ModalHeader` has the way back).
 */
export function ModalNav({
  label,
  opens = false,
  className,
  children,
}: {
  /** Accessible name, e.g. "Settings sections". */
  label: string;
  opens?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <nav
      aria-label={label}
      data-opens={opens || undefined}
      className={cn(
        "group/nav isolate flex md:block md:space-y-1 md:px-0",
        opens
          ? "flex-col px-1.5"
          : "aomi-modal-nav gap-1.5 overflow-x-auto px-4",
        className,
      )}
    >
      <MarkerGroup>{children}</MarkerGroup>
    </nav>
  );
}

export function ModalNavItem({
  label,
  icon: Icon,
  active,
  onClick,
  count,
}: {
  label: string;
  icon: IconComponent;
  active: boolean;
  onClick: () => void;
  /** Trailing tally, e.g. the number of entries in a Library section;
   * "loading" draws a placeholder until it is known. */
  count?: number | "loading";
}) {
  const ref = useRef<HTMLButtonElement>(null);
  // On phones the nav is a sideways strip: bring a deep-linked tab into view.
  useEffect(() => {
    const item = ref.current;
    const nav = item?.closest("nav");
    if (!active || !item || !nav || nav.scrollWidth <= nav.clientWidth) return;
    const offset =
      item.getBoundingClientRect().left - nav.getBoundingClientRect().left;
    nav.scrollLeft += offset - (nav.clientWidth - item.offsetWidth) / 2;
  }, [active]);
  return (
    <button
      ref={ref}
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "aomi-nav-row rounded-control type-row relative flex h-[34px] w-auto shrink-0 items-center gap-2.5 px-2.5 transition-colors md:w-full",
        // Phone tabs are pills tall enough to hit with a thumb.
        "max-md:h-9 max-md:gap-2 max-md:rounded-full max-md:px-3.5",
        // Or rows, when each opens a page of its own.
        "max-md:group-data-opens/nav:rounded-control max-md:group-data-opens/nav:h-12 max-md:group-data-opens/nav:w-full max-md:group-data-opens/nav:gap-3 max-md:group-data-opens/nav:bg-transparent max-md:group-data-opens/nav:px-2.5 max-md:group-data-opens/nav:font-normal",
        // The nav scrolls, so an offset outline would be clipped: draw the
        // keyboard ring inside the item instead, and none after a click.
        "focus-visible:ring-aomi-ring outline-none focus-visible:ring-2 focus-visible:ring-inset",
        "text-aomi-fg",
        active ? "font-medium" : "max-md:bg-aomi-surface",
      )}
    >
      {active ? (
        <Marker className="bg-aomi-accent-subtle rounded-control max-md:rounded-full max-md:group-data-opens/nav:hidden" />
      ) : null}
      {/* 10% over the 16px glyph so icons hold up next to row-size labels. */}
      <Icon className="size-[1.1rem] shrink-0" />
      <span className="min-w-0 flex-1 truncate text-left">{label}</span>
      {count === "loading" ? (
        <LoadingLine className="w-4" />
      ) : count !== undefined ? (
        <span className="font-normal tabular-nums">{count}</span>
      ) : null}
      <RowCaret className="hidden max-md:group-data-opens/nav:block" />
    </button>
  );
}

/**
 * Content-column header: the page's title, once, over an optional subtitle.
 * Keeps clear of the shell's close button. No rule underneath: the content
 * starts on the same surface, as in Library. `onBack`: the arrow to the
 * sections, on phones, where the title shares its line with the close button.
 * `toolsRef`: where the open page puts its own button (`ModalTools`).
 */
export function ModalHeader({
  title,
  description,
  titleId,
  trailing,
  toolsRef,
  onBack,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  titleId?: string;
  trailing?: ReactNode;
  toolsRef?: Ref<HTMLDivElement>;
  onBack?: () => void;
  className?: string;
}) {
  return (
    <header
      className={cn(
        "flex shrink-0 items-center gap-3 px-4 pt-4 pb-2 max-md:min-h-15 max-md:pt-2 max-md:pr-14 md:min-h-15 md:px-6 md:pt-5 md:pr-14 md:pb-3.5",
        className,
      )}
    >
      {onBack ? (
        <button
          type="button"
          data-back
          aria-label="Back"
          onClick={onBack}
          className="hover:bg-aomi-hover focus-visible:ring-aomi-ring -mr-2 -ml-2.5 flex size-10 shrink-0 items-center justify-center rounded-full outline-none focus-visible:ring-2 md:hidden"
        >
          <CaretLeftIcon className="size-5" />
        </button>
      ) : null}
      <div className="min-w-0 flex-1">
        <h2 id={titleId} className="type-title-page">
          {title}
        </h2>
        {description ? (
          <p className="type-meta text-aomi-muted mt-0.5">{description}</p>
        ) : null}
      </div>
      {trailing}
      {toolsRef ? (
        <div
          ref={toolsRef}
          className="flex shrink-0 items-center gap-1.5 md:mr-1"
        />
      ) : null}
    </header>
  );
}

/** The open page's end of the title line. */
export const ModalToolsContext = createContext<HTMLElement | null>(null);

/** Puts the page's own button on the modal's title line, while it is open. */
export function ModalTools({
  open,
  children,
}: {
  open: boolean;
  children: ReactNode;
}) {
  const slot = useContext(ModalToolsContext);
  return open && slot ? createPortal(children, slot) : null;
}
