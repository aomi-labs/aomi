"use client";

import { fieldClass, fieldLabel } from "./form-field";
import { cn } from "@/lib/cn";
import { Notice } from "@/ui/aomi/notice";
import { useState } from "react";
import { CircleNotchIcon } from "@/icons/ui-icons";
import * as Dialog from "@radix-ui/react-dialog";

import { AomiButton } from "./button";
import { DialogFrame } from "./confirm-dialog";
import type { RenameOptions } from "./rename-dialog";

/** The Rename dialog itself; `useRenameDialog` loads it on first open. */
export function RenameDialogBody({
  options,
  onClose,
}: {
  options: RenameOptions;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(options.value);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const trimmed = draft.trim();
  const unchanged = trimmed === options.value.trim();
  const canSave =
    !busy && !unchanged && (Boolean(trimmed) || Boolean(options.allowEmpty));

  const save = async () => {
    if (!canSave) return;
    setBusy(true);
    setError(null);
    try {
      if ((await options.onSave(trimmed)) !== false) return onClose();
    } catch {
      // A throw reads like `false`: stay open with the error.
    }
    setError("Couldn’t save that. Try again.");
    setBusy(false);
  };

  return (
    <DialogFrame
      role="dialog"
      open
      busy={busy}
      onOpenChange={(open) => !open && onClose()}
      title={options.title}
      description={options.description}
      onOpenAutoFocus={(event) => {
        event.preventDefault();
        const input = (
          event.currentTarget as HTMLElement | null
        )?.querySelector("input");
        input?.focus();
        input?.select();
      }}
      footer={
        <>
          <Dialog.Close asChild>
            <AomiButton disabled={busy}>Cancel</AomiButton>
          </Dialog.Close>
          <AomiButton
            variant="primary"
            disabled={!canSave}
            onClick={() => void save()}
          >
            {busy ? <CircleNotchIcon className="animate-spin" /> : null}
            Save
          </AomiButton>
        </>
      }
    >
      <form
        className="flex flex-col gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <label
          htmlFor="aomi-rename-input"
          className={cn(fieldLabel, "flex justify-between")}
        >
          Name{" "}
          <span aria-hidden className="tabular-nums">
            {draft.length}/{options.maxLength ?? 60}
          </span>
        </label>
        <input
          id="aomi-rename-input"
          value={draft}
          maxLength={options.maxLength ?? 60}
          placeholder={options.placeholder}
          disabled={busy}
          onChange={(event) => setDraft(event.target.value)}
          className={fieldClass}
        />

        {error ? <Notice>{error}</Notice> : null}
      </form>
    </DialogFrame>
  );
}
