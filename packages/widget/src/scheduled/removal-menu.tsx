"use client";

import { useState, type ReactNode } from "react";
import {
  ActionsMenu,
  type MenuItem,
} from "@/account/account-management/controls";
import { TrashIcon } from "@/icons/ui-icons";
import { ConfirmDialog } from "@/ui/aomi/confirm-dialog";

/** A popup's ⋯ menu, with removal behind one confirmation. */
export function RemovalMenu({
  subject,
  verb,
  items,
  description,
  remove,
}: {
  subject: string;
  verb: "Delete" | "Remove";
  items: MenuItem[];
  description: ReactNode;
  /** Resolves with a message when nothing was removed. */
  remove: () => Promise<string | undefined>;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  return (
    <>
      <ActionsMenu
        label={subject + " actions"}
        items={[
          ...items,
          {
            label: `${verb} ${subject.toLowerCase()}`,
            icon: TrashIcon,
            danger: true,
            onSelect: () => {
              setError(undefined);
              setOpen(true);
            },
          },
        ]}
      />
      <ConfirmDialog
        title={`${verb} ${subject.toLowerCase()}?`}
        description={description}
        tone="danger"
        confirmLabel={verb}
        busyLabel={verb === "Delete" ? "Deleting…" : "Removing…"}
        closeOnConfirm={false}
        open={open}
        onOpenChange={setOpen}
        busy={busy}
        onConfirm={async () => {
          setBusy(true);
          setError(undefined);
          const failure = await remove();
          setBusy(false);
          setError(failure);
          if (!failure) setOpen(false);
        }}
      >
        {error && (
          <p role="alert" className="type-meta text-aomi-danger">
            {error}
          </p>
        )}
      </ConfirmDialog>
    </>
  );
}
