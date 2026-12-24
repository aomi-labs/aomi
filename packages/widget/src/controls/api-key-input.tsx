"use client";

import { cn } from "@/lib/cn";
import { memo, useState, type FC } from "react";
import { EyeIcon, EyeSlashIcon, KeyIcon } from "@/icons/ui-icons";
import { useApiKey } from "@aomi-labs/react";
import { AomiButton } from "@/ui/aomi/button";
import { DialogFrame } from "@/ui/aomi/confirm-dialog";
import { fieldClass, FormField } from "@/ui/aomi/form-field";

export type ApiKeyInputProps = {
  className?: string;
  title?: string;
  description?: string;
};

export const ApiKeyInput: FC<ApiKeyInputProps> = ({
  className,
  title = "Agent key",
  description = "Private Agents need a key. Enter the one the Agent's builder shared with you.",
}) => {
  // The control context changes during every turn; only the key matters here.
  const { state, actions } = useApiKey();
  return (
    <ApiKeyDialog
      className={className}
      title={title}
      description={description}
      hasApiKey={Boolean(state.apiKey)}
      setApiKey={actions.setApiKey}
    />
  );
};

const ApiKeyDialog = memo(function ApiKeyDialog({
  className,
  title,
  description,
  hasApiKey,
  setApiKey,
}: ApiKeyInputProps & {
  hasApiKey: boolean;
  setApiKey: (apiKey: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [inputValue, setInputValue] = useState("");
  const [showKey, setShowKey] = useState(false);

  const save = () => {
    if (!inputValue.trim()) return;
    setApiKey(inputValue.trim());
    setOpen(false);
    setInputValue("");
  };

  return (
    <>
      <AomiButton
        variant="ghost"
        size="icon"
        className={cn("relative", className)}
        aria-label={hasApiKey ? "Agent key configured" : "Set Agent key"}
        onClick={() => setOpen(true)}
      >
        <KeyIcon className={cn("size-4", hasApiKey && "text-aomi-success")} />
      </AomiButton>
      <DialogFrame
        role="dialog"
        open={open}
        onOpenChange={setOpen}
        title={title}
        description={description}
        footer={
          <>
            {hasApiKey && (
              <AomiButton
                onClick={() => {
                  setApiKey(null);
                  setInputValue("");
                }}
              >
                Clear
              </AomiButton>
            )}
            <AomiButton
              variant="primary"
              onClick={save}
              disabled={!inputValue.trim()}
            >
              Save
            </AomiButton>
          </>
        }
      >
        <FormField
          label="Agent key"
          hint={hasApiKey ? "Agent key is configured" : undefined}
        >
          <span className="relative block">
            <input
              type={showKey ? "text" : "password"}
              placeholder={hasApiKey ? "********" : "Enter the Agent key"}
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              className={cn(fieldClass, "pr-10")}
            />
            <AomiButton
              variant="ghost"
              size="icon-sm"
              className="absolute inset-y-0 right-1.5 my-auto"
              onClick={() => setShowKey(!showKey)}
              aria-label={showKey ? "Hide Agent key" : "Show Agent key"}
            >
              {showKey ? <EyeIcon /> : <EyeSlashIcon />}
            </AomiButton>
          </span>
        </FormField>
      </DialogFrame>
    </>
  );
});
