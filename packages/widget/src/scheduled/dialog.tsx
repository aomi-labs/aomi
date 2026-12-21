"use client";

import { type ReactNode } from "react";
import { CaretDownIcon } from "@/icons/ui-icons";
import { SheetPage } from "@/ui/aomi/sheet-stack";
import { SheetHeader } from "@/wallet/picker/sheet-parts";

export function Disclosure({
  title,
  children,
  expanded = false,
}: {
  title: ReactNode;
  children: ReactNode;
  expanded?: boolean;
}) {
  return (
    <details
      open={expanded}
      className="border-aomi-border-soft group border-t pt-3"
    >
      <summary className="type-row flex cursor-pointer list-none items-center gap-2 font-medium [&::-webkit-details-marker]:hidden">
        {title}
        <CaretDownIcon
          className="text-aomi-muted ml-auto group-open:rotate-180"
          size={14}
        />
      </summary>
      <div className="mt-3 grid grid-cols-1 gap-2.5">{children}</div>
    </details>
  );
}

export function ConditionProgram({ program }: { program: string }) {
  return (
    <pre className="bg-aomi-surface-2 type-meta rounded-control max-h-52 overflow-auto p-3 font-mono break-words whitespace-pre-wrap">
      {program}
    </pre>
  );
}

export function Dialog({
  title,
  description,
  leading,
  menu,
  depth = 0,
  children,
  actions,
  close,
}: {
  title: string;
  description: ReactNode;
  leading?: ReactNode;
  menu?: ReactNode;
  depth?: number;
  children: ReactNode;
  actions?: ReactNode;
  close: () => void;
}) {
  return (
    <SheetPage depth={depth}>
      <SheetHeader
        title={title}
        description={description}
        leading={leading}
        actions={menu}
        onClose={close}
      />
      <div className="type-row flex min-h-0 flex-col gap-4 overflow-y-auto overscroll-contain px-5 pt-1 pb-5">
        {children}
      </div>
      {actions && (
        <footer className="border-aomi-border mt-auto flex shrink-0 flex-wrap items-center justify-between gap-2 border-t px-4 py-3">
          {actions}
        </footer>
      )}
    </SheetPage>
  );
}
