"use client";
import { fieldClass, FormField } from "@/ui/aomi/form-field";
import { cn } from "@/lib/cn";
import type { AomiPackage } from "@aomi-labs/client";
import { useState, type FormEvent, type ReactNode } from "react";
import { KeyIcon, LockIcon } from "@/icons/ui-icons";
import {
  AomiSheet,
  SheetHeader,
  sheetBody,
  SheetFooter,
} from "@/ui/aomi/aomi-sheet";
import { AomiButton } from "@/ui/aomi/button";
import { Notice } from "@/ui/aomi/notice";
import { PackageTile } from "@/icons/package-mark";
import { packageIconUrl } from "@/icons/preview-package-icons";
import { personSlots } from "./model";

/** Header, body and the Cancel and submit buttons. */
function SheetForm({
  title,
  description,
  leading,
  submit,
  canSubmit,
  error,
  onSubmit,
  onClose,
  children,
}: {
  title: string;
  description?: string;
  leading: ReactNode;
  submit: string;
  canSubmit: boolean;
  error: string | null;
  onSubmit: () => Promise<void>;
  onClose: () => void;
  children: ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  const send = async (event: FormEvent) => {
    event.preventDefault();
    if (!canSubmit || busy) return;
    setBusy(true);
    await onSubmit();
    setBusy(false);
  };
  return (
    <AomiSheet onClose={onClose}>
      <SheetHeader
        title={title}
        description={description}
        mark={leading}
        onClose={onClose}
      />
      <form
        onSubmit={(event) => void send(event)}
        className="flex min-h-0 flex-col"
      >
        <div className={sheetBody}>
          {children}
          {error ? <Notice>{error}</Notice> : null}
        </div>
        <SheetFooter>
          <AomiButton onClick={onClose}>Cancel</AomiButton>
          <AomiButton
            type="submit"
            variant="primary"
            disabled={!canSubmit || busy}
          >
            {submit}
          </AomiButton>
        </SheetFooter>
      </form>
    </AomiSheet>
  );
}

/**
 * "Add with code": a private package's activation code. The code lives in
 * this field and the one request; never in storage or a log.
 */
export function AddWithCodeSheet({
  onActivate,
  onClose,
}: {
  /** Resolves to a message to show in place, or null on success. */
  onActivate: (code: string) => Promise<string | null>;
  onClose: () => void;
}) {
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  return (
    <SheetForm
      title="Add a private package"
      leading={<KeyIcon aria-hidden className="size-5" />}
      submit="Add"
      canSubmit={code.trim() !== ""}
      error={error}
      onSubmit={async () => setError(await onActivate(code.trim()))}
      onClose={onClose}
    >
      <FormField
        label="Activation code"
        hint="Codes come from the package’s builder."
      >
        <input
          id="package-code"
          autoComplete="off"
          spellCheck={false}
          placeholder="Paste the code"
          value={code}
          onChange={(event) => {
            setCode(event.target.value);
            setError(null);
          }}
          className={cn(fieldClass, "font-mono")}
        />
      </FormField>
    </SheetForm>
  );
}

/**
 * The person's own secrets for a package: one hidden field per person slot.
 * Saved values are never shown again; an empty field keeps its saved value.
 */
export function ConnectSheet({
  row,
  onSave,
  onClose,
}: {
  row: AomiPackage;
  /** Saves the filled slots; false when the backend refused. */
  onSave: (values: [slot: string, value: string][]) => Promise<boolean>;
  onClose: () => void;
}) {
  const slots = personSlots(row);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const filled = slots
    .map((slot): [string, string] => [
      slot.name,
      (drafts[slot.name] ?? "").trim(),
    ])
    .filter(([, value]) => value);
  const complete = slots.every(
    (slot) =>
      !slot.required || slot.status === "ready" || drafts[slot.name]?.trim(),
  );
  const replacing = slots.some((slot) => slot.status === "ready");
  return (
    <SheetForm
      title={`Connect ${row.display_name}`}
      description="Add your secret once (usually an API key). It works in every chat."
      leading={<PackageTile id={row.id} iconUrl={packageIconUrl(row)} />}
      submit={replacing ? "Save" : "Connect"}
      canSubmit={complete && filled.length > 0}
      error={error}
      onSubmit={async () => {
        if (await onSave(filled)) onClose();
        else setError("Couldn’t save the secret. Please try again.");
      }}
      onClose={onClose}
    >
      {slots.map((slot) => {
        const id = `package-key-${row.package_id}-${slot.name}`;
        return (
          <FormField
            key={slot.name}
            label={slot.required ? slot.name : `${slot.name} · optional`}
            hint={slot.description || undefined}
          >
            <input
              id={id}
              type="password"
              autoComplete="new-password"
              placeholder={
                slot.status === "ready"
                  ? "Saved · paste a new secret"
                  : "Paste your secret"
              }
              value={drafts[slot.name] ?? ""}
              onChange={(event) => {
                setDrafts((current) => ({
                  ...current,
                  [slot.name]: event.target.value,
                }));
                setError(null);
              }}
              className={fieldClass}
            />
          </FormField>
        );
      })}
      <Notice tone="neutral">
        Stored encrypted in your Aomi account. The package’s code only receives
        it during a call.
      </Notice>
    </SheetForm>
  );
}
