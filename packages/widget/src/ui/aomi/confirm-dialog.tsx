"use client";

import { cn } from "@/lib/cn";
import { useWidgetOverlay } from "@/ui/widget-scope";

import {
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import * as Dialog from "@radix-ui/react-dialog";

import { AomiButton } from "./button";
import { InSheetContext } from "./aomi-sheet";

export type ConfirmDialogOptions = {
  title: ReactNode;
  description?: ReactNode;
  /** Extra body below the description (a summary card, an address…). */
  children?: ReactNode;
  confirmLabel?: string;
  /** `null` drops Cancel, for a finished state with a single way out. */
  cancelLabel?: string | null;
  /** `danger` fills the confirm button red; use it for irreversible actions. */
  tone?: "default" | "danger";
};

export type ConfirmDialogProps = ConfirmDialogOptions & {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
  /** Disables both buttons and blocks dismissal while work runs. */
  busy?: boolean;
  /** Label shown on the confirm button while `busy`. */
  busyLabel?: string;
  /** Disables only the confirm button; say why in the description. */
  confirmDisabled?: boolean;
  /** Close as soon as confirm is pressed (default). Turn off to drive `busy`. */
  closeOnConfirm?: boolean;
  /** Portal target, for hosts that scope the theme class below <body>. */
  container?: HTMLElement | null;
};

/**
 * The in-agent replacement for `window.confirm`: a small modal alert with a
 * title, optional description/body, Cancel and a confirm action. Cancel holds
 * initial focus so Enter never commits a destructive action by accident.
 * For the one-line `if (!confirm(…)) return` shape, use `useConfirmDialog`.
 */
export function ConfirmDialog({
  open,
  onOpenChange,
  onConfirm,
  title,
  description,
  children,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  tone = "default",
  busy = false,
  busyLabel,
  confirmDisabled = false,
  closeOnConfirm = true,
  container,
}: ConfirmDialogProps) {
  return (
    <DialogFrame
      open={open}
      busy={busy}
      container={container}
      onOpenChange={onOpenChange}
      title={title}
      description={description}
      footer={
        <>
          {cancelLabel !== null && (
            <Dialog.Close asChild>
              <AomiButton variant="ghost" disabled={busy}>
                {cancelLabel}
              </AomiButton>
            </Dialog.Close>
          )}
          <AomiButton
            variant={tone === "danger" ? "danger-fill" : "primary"}
            disabled={busy || confirmDisabled}
            onClick={() => {
              onConfirm();
              if (closeOnConfirm) onOpenChange(false);
            }}
          >
            {busy && busyLabel ? busyLabel : confirmLabel}
          </AomiButton>
        </>
      }
    >
      {children}
    </DialogFrame>
  );
}

/**
 * The small modal every Aomi dialog shares: title, optional description,
 * a body, and a right-aligned footer (Cancel first, the committing button
 * last). `busy` blocks dismissal while work runs.
 */
export function DialogFrame({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  busy = false,
  container,
  onOpenAutoFocus,
  role = "alertdialog",
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  footer: ReactNode;
  busy?: boolean;
  container?: HTMLElement | null;
  onOpenAutoFocus?: (event: Event) => void;
  /** `dialog` for a form; `alertdialog` (default) for a confirm. */
  role?: "dialog" | "alertdialog";
}) {
  const widgetContainer = useWidgetOverlay();
  const stacked = useContext(InSheetContext);
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next && busy) return;
        onOpenChange(next);
      }}
    >
      <Dialog.Portal container={widgetContainer ?? container}>
        <Dialog.Overlay
          // Inside a sheet the sheet's backdrop already dims the page.
          className={cn(
            "z-modal fixed inset-0",
            !stacked && "bg-aomi-backdrop backdrop-blur-aomi",
          )}
        />
        <Dialog.Content
          role={role}
          // Radix wires aria-describedby to Description; opt out without one.
          {...(description ? {} : { "aria-describedby": undefined })}
          onOpenAutoFocus={onOpenAutoFocus}
          className="border-aomi-border bg-aomi-raised text-aomi-fg rounded-shell shadow-modal z-modal fixed left-1/2 top-1/2 max-h-[calc(100vh-2rem)] w-[calc(100%-2rem)] max-w-[420px] -translate-x-1/2 -translate-y-1/2 overflow-y-auto border p-5 focus:outline-none"
        >
          <Dialog.Title className="type-title">{title}</Dialog.Title>
          {description ? (
            <Dialog.Description className="type-control text-aomi-muted mt-1.5">
              {description}
            </Dialog.Description>
          ) : null}
          {children ? <div className="mt-4">{children}</div> : null}
          <div className="mt-5 flex justify-end gap-2">{footer}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/**
 * Promise-returning confirm for handlers that used `window.confirm`:
 *
 *   const { confirm, dialog } = useConfirmDialog();
 *   if (!(await confirm({ title: "Unlink wallet?", tone: "danger" }))) return;
 *   …
 *   return <>{…}{dialog}</>;
 *
 * Resolves `true` on confirm, `false` on cancel, Escape, outside click or
 * unmount. Render `dialog` once anywhere in the component.
 */
export function useConfirmDialog(): {
  confirm: (options: ConfirmDialogOptions) => Promise<boolean>;
  dialog: ReactNode;
} {
  const [request, setRequest] = useState<ConfirmDialogOptions | null>(null);
  const resolver = useRef<((confirmed: boolean) => void) | null>(null);

  const settle = useCallback((confirmed: boolean) => {
    resolver.current?.(confirmed);
    resolver.current = null;
    setRequest(null);
  }, []);

  useEffect(() => () => resolver.current?.(false), []);

  const confirm = useCallback((options: ConfirmDialogOptions) => {
    // A second request supersedes an unanswered one, which counts as cancel.
    resolver.current?.(false);
    setRequest(options);
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve;
    });
  }, []);

  const dialog = (
    <ConfirmDialog
      {...request}
      title={request?.title}
      open={request !== null}
      onOpenChange={(open) => {
        if (!open) settle(false);
      }}
      onConfirm={() => settle(true)}
      closeOnConfirm={false}
    />
  );

  return { confirm, dialog };
}
