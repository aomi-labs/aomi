"use client";

import { cn } from "@/lib/cn";
import {
  createContext,
  useContext,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { CaretLeftIcon } from "@/icons/ui-icons";
import { ModalBackdrop } from "@/ui/modal-backdrop";
import { AomiButton } from "@/ui/aomi/button";
import { ModalCloseButton } from "@/ui/aomi/modal-shell";
import { liftIn, LiftOut, riseIn } from "@/ui/aomi/motion";
import { useWidgetOverlay } from "@/ui/widget-scope";

/**
 * The card of the `AomiSheet` around this content. A dialog opened from a
 * sheet slides up inside that card instead of stacking a second one on it.
 */
export const SheetCardContext = createContext<HTMLElement | null>(null);

type SheetSize = "small" | "medium" | "large";

/** Every popup's width and height. Height follows the content up to these. */
const SIZES: Record<SheetSize, string> = {
  small: "max-h-[min(720px,92vh)] max-w-[422px]",
  medium: "max-h-[min(820px,94dvh)] max-w-[600px]",
  large: "max-h-[min(820px,94dvh)] max-w-[800px]",
};
const SheetSizeContext = createContext<SheetSize>("small");

/**
 * The wallet popup's card: every Aomi popup and standalone page (connect,
 * sign) renders in it. Its content is a `SheetHeader`, a `sheetBody` and,
 * when it can be cancelled, a `SheetFooter`. Without a backdrop the page
 * shows behind it and stays clickable.
 */
export function AomiSheet({
  children,
  onClose,
  backdrop = true,
  size = "small",
  fullMobile = size !== "small",
  className,
}: {
  children: ReactNode;
  /** Backdrop click and Escape; omitted, only the header's close button closes. */
  onClose?: () => void;
  backdrop?: boolean;
  /** Small for one choice, medium for reading and forms, large for two columns. */
  size?: SheetSize;
  /** Use the available phone viewport. Medium and large always do. */
  fullMobile?: boolean;
  className?: string;
}) {
  const overlay = useWidgetOverlay();
  const [card, setCard] = useState<HTMLElement | null>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  return (
    <Dialog.Root
      open
      onOpenChange={(next) => {
        if (!next) onClose?.();
      }}
      // Wallet and provider popups must stay usable while a step waits on them.
      modal={false}
    >
      <Dialog.Portal container={overlay}>
        <Dialog.Content
          onOpenAutoFocus={(event) => {
            openerRef.current =
              document.activeElement instanceof HTMLElement
                ? document.activeElement
                : null;
            // Focus the card, not its first button: a ring on × reads as a hover.
            event.preventDefault();
            (event.currentTarget as HTMLElement).focus();
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (openerRef.current?.isConnected) openerRef.current.focus();
            openerRef.current = null;
          }}
          aria-modal="true"
          onInteractOutside={(event) => event.preventDefault()}
          className={cn(
            // Fading this parent would isolate the backdrop blur from the page.
            "z-modal fixed inset-0 flex items-center justify-center p-4 outline-none",
            fullMobile && "max-sm:p-0",
            backdrop ? "pointer-events-auto" : "pointer-events-none",
          )}
        >
          {backdrop ? (
            <ModalBackdrop aria-label="Close" onClick={onClose} />
          ) : null}
          {/* z-10: local stacking, the sheet above its backdrop. */}
          <div
            ref={setCard}
            data-lift=""
            className={cn(
              "border-aomi-border bg-aomi-raised text-aomi-fg rounded-shell shadow-modal pointer-events-auto relative z-10 flex w-full flex-col overflow-hidden border text-left",
              SIZES[size],
              liftIn,
              className,
              fullMobile && riseIn,
              fullMobile &&
                "max-sm:h-dvh max-sm:max-h-dvh max-sm:max-w-none max-sm:rounded-none max-sm:border-0 max-sm:pt-[env(safe-area-inset-top)] max-sm:pb-[env(safe-area-inset-bottom)]",
            )}
          >
            <SheetSizeContext.Provider value={size}>
              <SheetCardContext.Provider value={card}>
                {children}
              </SheetCardContext.Provider>
            </SheetSizeContext.Provider>
          </div>
          <LiftOut />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

const markTile =
  "bg-aomi-surface-2 rounded-control flex size-10 shrink-0 items-center justify-center";

/**
 * A popup's title row: the subject's mark in one 40px tile (or a back arrow
 * on a later step), the title, a line under it, and the close button.
 */
export function SheetHeader({
  title,
  description,
  mark,
  marks,
  onBack,
  actions,
  onClose,
}: {
  title: ReactNode;
  description?: ReactNode;
  mark?: ReactNode;
  /** Two subjects, such as Aomi and the app it connects to, above the title. */
  marks?: readonly ReactNode[];
  onBack?: () => void;
  actions?: ReactNode;
  onClose: () => void;
}) {
  return (
    <header className="flex shrink-0 items-start gap-3 px-5 pt-5 pb-3">
      {onBack ? (
        <AomiButton
          variant="ghost"
          size="icon-sm"
          aria-label="Back"
          onClick={onBack}
          className="-ml-1.5"
        >
          <CaretLeftIcon className="size-4" />
        </AomiButton>
      ) : mark ? (
        <span className={markTile}>{mark}</span>
      ) : null}
      <div
        className={cn(
          "min-w-0 flex-1",
          mark && !onBack && "flex min-h-10 flex-col justify-center",
        )}
      >
        {marks?.length && !onBack ? (
          <div aria-hidden className="mb-3 flex gap-2">
            {marks.map((item, index) => (
              <span key={index} className={markTile}>
                {item}
              </span>
            ))}
          </div>
        ) : null}
        <Dialog.Title
          className="type-title line-clamp-2 leading-7 text-balance [overflow-wrap:anywhere]"
          onMouseEnter={({ currentTarget: el }) => {
            // The whole title on hover, only when some of it is cut off.
            if (el.scrollHeight > el.clientHeight)
              el.title = el.textContent ?? "";
            else el.removeAttribute("title");
          }}
        >
          {title}
        </Dialog.Title>
        {description ? (
          <Dialog.Description className="type-meta text-aomi-muted">
            {description}
          </Dialog.Description>
        ) : null}
      </div>
      {actions}
      <ModalCloseButton label="Close" onClick={onClose} className="-mr-2.5" />
    </header>
  );
}

/** The scrolling part of a popup, between its header and footer. */
export const sheetBody =
  "flex min-h-0 flex-col gap-5 overflow-y-auto overscroll-contain px-5 pt-2 pb-5";

/**
 * A popup's buttons, 40px high: Cancel first, the one main action last. In a
 * small popup the main action fills the row; in a wider one every button is as
 * wide as its label, at the right.
 */
export function SheetFooter({ className, ...props }: ComponentProps<"footer">) {
  const small = useContext(SheetSizeContext) === "small";
  return (
    <footer
      className={cn(
        "border-aomi-border mt-auto flex shrink-0 flex-wrap gap-2 border-t p-5 [&>button]:h-10 [&>button]:px-5",
        small
          ? "[&>[data-variant$=primary]]:flex-1 [&>[data-variant=danger-fill]]:flex-1"
          : "justify-end",
        className,
      )}
      {...props}
    />
  );
}
