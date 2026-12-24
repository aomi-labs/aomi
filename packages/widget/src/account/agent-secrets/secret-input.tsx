"use client";

import { cn } from "@/lib/cn";
import { useState, type FC } from "react";
import {
  EyeIcon,
  EyeSlashIcon,
  PlusIcon,
  ShieldIcon,
  XIcon,
} from "@/icons/ui-icons";
import { useControl } from "@aomi-labs/react";
import { AomiButton } from "@/ui/aomi/button";
import { DialogFrame } from "@/ui/aomi/confirm-dialog";
import { fieldClass, fieldLabel } from "@/ui/aomi/form-field";

export type SecretInputProps = {
  className?: string;
  title?: string;
  description?: string;
};

type SecretEntry = { name: string; value: string };

export const SecretInput: FC<SecretInputProps> = ({
  className,
  title = "Session secrets",
  description = "API keys and other secrets your tools can use in this session. Kept in memory only, never saved.",
}) => {
  const { ingestSecrets, clearSecrets } = useControl();
  const [open, setOpen] = useState(false);
  const [entries, setEntries] = useState<SecretEntry[]>([
    { name: "", value: "" },
  ]);
  const [savedNames, setSavedNames] = useState<string[]>([]);
  const [showValues, setShowValues] = useState(false);
  const [saving, setSaving] = useState(false);

  const hasSecrets = savedNames.length > 0;

  const updateEntry = (index: number, field: "name" | "value", val: string) => {
    setEntries((prev) => {
      const next = [...prev];
      next[index] = { ...next[index], [field]: val };
      return next;
    });
  };

  const addEntry = () => {
    setEntries((prev) => [...prev, { name: "", value: "" }]);
  };

  const removeEntry = (index: number) => {
    setEntries((prev) => prev.filter((_, i) => i !== index));
  };

  const validEntries = entries.filter((e) => e.name.trim() && e.value.trim());

  const handleSave = async () => {
    if (validEntries.length === 0) return;
    setSaving(true);
    try {
      const secrets: Record<string, string> = {};
      for (const entry of validEntries) {
        secrets[entry.name.trim()] = entry.value.trim();
      }
      await ingestSecrets(secrets);
      setSavedNames((prev) => [...new Set([...prev, ...Object.keys(secrets)])]);
      setEntries([{ name: "", value: "" }]);
      setOpen(false);
    } catch (error) {
      console.error("[SecretInput] Failed to ingest secrets:", error);
    } finally {
      setSaving(false);
    }
  };

  const handleClear = async () => {
    setSaving(true);
    try {
      await clearSecrets();
      setSavedNames([]);
      setEntries([{ name: "", value: "" }]);
    } catch (error) {
      console.error("[SecretInput] Failed to clear secrets:", error);
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <AomiButton
        variant="ghost"
        size="icon"
        className={cn("relative", className)}
        aria-label={hasSecrets ? "Secrets configured" : "Add secrets"}
        onClick={() => setOpen(true)}
      >
        <ShieldIcon
          className={cn("size-4", hasSecrets && "text-aomi-success")}
        />
      </AomiButton>
      <DialogFrame
        role="dialog"
        open={open}
        onOpenChange={setOpen}
        title={title}
        description={description}
        footer={
          <>
            {hasSecrets && (
              <AomiButton onClick={() => void handleClear()} disabled={saving}>
                Clear all
              </AomiButton>
            )}
            <AomiButton
              variant="primary"
              onClick={() => void handleSave()}
              disabled={validEntries.length === 0 || saving}
            >
              Save
            </AomiButton>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          {hasSecrets && (
            <p className="type-meta text-aomi-muted">
              {savedNames.length} secret{savedNames.length > 1 ? "s" : ""}{" "}
              configured: {savedNames.join(", ")}
            </p>
          )}

          <div className={cn(fieldLabel, "flex items-center gap-2")}>
            <span className="flex-1">Name</span>
            <span className="flex flex-1 items-center gap-1">
              Value
              <AomiButton
                variant="ghost"
                size="icon-sm"
                className="-my-1.5"
                onClick={() => setShowValues(!showValues)}
                aria-label={showValues ? "Hide values" : "Show values"}
              >
                {showValues ? <EyeIcon /> : <EyeSlashIcon />}
              </AomiButton>
            </span>
          </div>
          {entries.map((entry, index) => (
            <div key={index} className="flex items-center gap-2">
              <input
                type="text"
                aria-label="Name"
                placeholder="MY_API_KEY"
                value={entry.name}
                onChange={(e) => updateEntry(index, "name", e.target.value)}
                className={cn(fieldClass, "flex-1")}
              />
              <input
                type={showValues ? "text" : "password"}
                aria-label="Value"
                placeholder="sk-..."
                value={entry.value}
                onChange={(e) => updateEntry(index, "value", e.target.value)}
                className={cn(fieldClass, "flex-1")}
              />
              {entries.length > 1 && (
                <AomiButton
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => removeEntry(index)}
                  aria-label="Remove entry"
                >
                  <XIcon />
                </AomiButton>
              )}
            </div>
          ))}

          <AomiButton
            variant="ghost"
            size="sm"
            className="-ml-1 self-start"
            onClick={addEntry}
          >
            <PlusIcon />
            Add another
          </AomiButton>
        </div>
      </DialogFrame>
    </>
  );
};
