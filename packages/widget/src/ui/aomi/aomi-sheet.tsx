"use client";

import { cn } from "@/lib/cn";
import { createContext, useRef, useState, type ReactNode } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { ModalBackdrop } from "@/ui/modal-backdrop";
import { useWidgetOverlay } from "@/ui/widget-scope";

/**
 * The card of the `AomiSheet` around this content. A dialog opened from a
 * sheet slides up inside that card instead of stacking a second one on it.
 */
export const SheetCardContext = createContext<HTMLElement | null>(null);

/**
 * The wallet popup's card: every Aomi popup and standalone page (connect,
 * sign) renders in it. Build its content from `sheet-parts`. Without a
 * backdrop the page shows behind it and stays clickable.
 */
export function AomiSheet({
  children,
  onClose,
  backdrop = true,
  fullMobile = false,
  className,
}: {
  children: ReactNode;
  /** Backdrop click and Escape; omitted, only the header's close button closes. */
  onClose?: () => void;
  backdrop?: boolean;
  /** Use the available phone viewport for long, scrollable content. */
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
            <ModalBackdrop
              aria-label="Close"
              onClick={onClose}
              className="duration-fast transition-colors motion-reduce:transition-none starting:bg-transparent"
            />
          ) : null}
          {/* z-10: local stacking, the sheet above its backdrop. */}
          <div
            ref={setCard}
            className={cn(
              "border-aomi-border bg-aomi-raised text-aomi-fg rounded-shell shadow-modal animate-in zoom-in-98 fade-in-0 ease-aomi pointer-events-auto relative z-10 flex max-h-[min(720px,92vh)] w-full max-w-[422px] flex-col overflow-hidden border text-left duration-(--aomi-duration-base) motion-reduce:animate-none",
              className,
              fullMobile &&
                "max-sm:h-dvh max-sm:max-h-dvh max-sm:max-w-none max-sm:rounded-none max-sm:border-0 max-sm:pt-[env(safe-area-inset-top)] max-sm:pb-[env(safe-area-inset-bottom)]",
            )}
          >
            <SheetCardContext.Provider value={card}>
              {children}
            </SheetCardContext.Provider>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
