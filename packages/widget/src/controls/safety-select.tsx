"use client";

import { cn } from "@/lib/cn";
import { useWidgetStorage } from "@/lib/widget-storage";
import type { ScopedStorage } from "@aomi-labs/client";

import {
  createContext,
  useContext,
  useEffect,
  useState,
  type FC,
  type ReactNode,
} from "react";
import { WarningIcon } from "@/icons/ui-icons";
import { useOptionalAomiRuntime } from "@aomi-labs/react";
import type { TransactionSafetyMode } from "@aomi-labs/client";
import { Button } from "@/ui/button";
import { AomiButton } from "@/ui/aomi/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/ui/popover";
import { useAomiWalletKit } from "@/wallet/context";
import {
  TRANSACTION_SAFETY_LEVELS,
  YOLO_CONFIRM_BODY,
  YOLO_CONFIRM_TITLE,
  transactionSafetyLevel,
} from "@/account/policy/transaction-safety-levels";
import {
  useThreadTransactionSafety,
  type ThreadTransactionSafety,
} from "@/account/policy/use-thread-transaction-safety";
import { requestSettingsOpen } from "@/account/settings-events";
import {
  ControlMenuCheck,
  ControlMenuTitle,
  ControlSelectChevron,
  controlMenuContentClass,
  controlMenuIconClass,
  controlMenuItemClass,
  composerSelectLabelClass,
  composerSelectTriggerClass,
  controlSelectTriggerClass,
} from "./control-menu";

export type SafetySelectProps = { className?: string };

function useChatSafety(enabled: boolean, canHold: boolean) {
  const walletKit = useAomiWalletKit();
  const runtime = useOptionalAomiRuntime();
  return useThreadTransactionSafety({
    threadId: runtime?.currentThreadId,
    // A chat has a backend thread once the backend has sent it events.
    threadReady: Boolean(runtime?.events.length),
    enabled:
      enabled &&
      Boolean(runtime) &&
      Boolean(walletKit.accountUser) &&
      !walletKit.accountGuest,
    canHold,
  });
}

const ThreadSafetyContext = createContext<ThreadTransactionSafety | null>(null);

/**
 * Chat safety shared by the composer's selector and its send paths. Only a
 * composer that awaits `commitHeld` before sending may mount this, since it
 * lets a new chat hold a level for its first turn.
 */
export function ThreadSafetyProvider({
  enabled = true,
  children,
}: {
  enabled?: boolean;
  children: ReactNode;
}) {
  const safety = useChatSafety(enabled, true);
  return (
    <ThreadSafetyContext.Provider value={safety}>
      {children}
    </ThreadSafetyContext.Provider>
  );
}

export const useThreadSafety = () => useContext(ThreadSafetyContext);

const DEFAULT_KEY = "aomi:transaction-safety-default";

/** The last account default this browser saw, so the trigger can render with
 * the model selector instead of popping in once the account request lands. */
function rememberedDefault(storage: ScopedStorage): TransactionSafetyMode {
  try {
    const stored = storage.migrate("safetyDefault", DEFAULT_KEY);
    const level = TRANSACTION_SAFETY_LEVELS.find(({ id }) => id === stored);
    if (level) return level.id;
  } catch {
    /* Storage can be blocked; fall back to the platform default. */
  }
  return "balanced";
}

/**
 * Each chat's last loaded level, shown while it reloads. Keyed by the widget
 * instance's storage so two widgets on one page never share it.
 */
const lastThreadModes = new WeakMap<
  ScopedStorage,
  Map<string, TransactionSafetyMode>
>();
function lastThreadModesFor(storage: ScopedStorage) {
  let modes = lastThreadModes.get(storage);
  if (!modes) lastThreadModes.set(storage, (modes = new Map()));
  return modes;
}

function rememberDefault(storage: ScopedStorage, mode: TransactionSafetyMode) {
  try {
    storage.set("safetyDefault", mode);
  } catch {
    /* Only a first-paint hint; nothing to recover. */
  }
}

/**
 * This chat's transaction safety level, always named on the trigger. It is
 * present from first paint and never shows a loading state: signed out it
 * shows the default and can't be opened; while a level loads the trigger is
 * inert and shows this chat's last known level, else the account default.
 * A started chat whose level fails to load reads as unavailable (with a retry).
 * Outside a ThreadSafetyProvider nothing gates the first send, so the level
 * locks until the chat has started.
 */
export const SafetySelect: FC<SafetySelectProps> = ({ className }) => {
  const storage = useWidgetStorage();
  const shared = useThreadSafety();
  const local = useChatSafety(!shared, false);
  const safety = shared ?? local;
  const walletKit = useAomiWalletKit();
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const threadId = useOptionalAomiRuntime()?.currentThreadId;
  const accountMode = safety.account?.mode;
  useEffect(() => {
    if (accountMode) rememberDefault(storage, accountMode);
  }, [accountMode]);

  const signedIn = Boolean(walletKit.accountUser) && !walletKit.accountGuest;
  const lastThreadMode = lastThreadModesFor(storage);
  if (threadId && safety.started && safety.mode)
    lastThreadMode.set(threadId, safety.mode);

  if (!signedIn || (!safety.mode && !safety.unavailable)) {
    const level = transactionSafetyLevel(
      (threadId && lastThreadMode.get(threadId)) ||
        safety.account?.mode ||
        rememberedDefault(storage),
    );
    return (
      <Button
        type="button"
        variant="ghost"
        aria-disabled="true"
        aria-busy={signedIn}
        aria-label={`Guard policy: ${level.label}`}
        title={signedIn ? undefined : "Sign in to change the guard policy"}
        className={cn(
          controlSelectTriggerClass,
          "w-auto cursor-default justify-start hover:bg-transparent",
          !signedIn && "opacity-60",
          level.danger && "text-aomi-danger hover:text-aomi-danger",
          className,
        )}
      >
        <div className="flex items-center gap-px md:gap-1.5">
          <level.Icon
            className={cn("h-3 w-3 shrink-0", !level.danger && "opacity-60")}
          />
          <span
            className={cn(
              "truncate",
              signedIn && !level.danger && "text-aomi-muted",
            )}
          >
            {level.label}
          </span>
        </div>
        <ControlSelectChevron />
      </Button>
    );
  }

  const level = safety.mode ? transactionSafetyLevel(safety.mode) : undefined;
  const accountLevel = safety.account
    ? transactionSafetyLevel(safety.account.mode)
    : undefined;
  // Only a composer's provider can hold a new chat's choice for turn one.
  const locked = !safety.started && !shared;

  const apply = (mode: TransactionSafetyMode) => {
    setOpen(false);
    setConfirming(false);
    void safety.select(mode);
  };
  const choose = (mode: TransactionSafetyMode) => {
    if (mode === "yolo" && safety.mode !== "yolo")
      setConfirming(true);
    else apply(mode);
  };

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        setConfirming(false);
        if (next) safety.refreshAccount();
      }}
    >
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          role="combobox"
          aria-expanded={open}
          aria-label={`Guard policy: ${level?.label ?? "Unavailable"}`}
          disabled={safety.busy}
          className={cn(
            composerSelectTriggerClass,
            (!level || level.danger) &&
              "text-aomi-danger hover:text-aomi-danger",
            className,
          )}
        >
          <div className="flex items-center gap-px md:gap-1.5">
            {level ? (
              <level.Icon
                className={cn(
                  "h-3 w-3 shrink-0",
                  !level.danger && "opacity-60",
                )}
              />
            ) : (
              <WarningIcon className="h-3 w-3 shrink-0" />
            )}
            <span
              className={
                level && !level.danger ? composerSelectLabelClass : "truncate"
              }
            >
              {level?.label ?? "Unavailable"}
            </span>
          </div>
          <ControlSelectChevron />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        side="bottom"
        sideOffset={4}
        avoidCollisions
        collisionPadding={8}
        className={controlMenuContentClass}
      >
        {!level ? (
          <>
            <ControlMenuTitle>Guard policy</ControlMenuTitle>
            <p
              role="alert"
              className="text-aomi-danger break-words px-2.5 type-meta"
            >
              {safety.error ?? "Could not load this chat's safety level."}
            </p>
            <div className="mt-3 flex justify-end px-2.5 pb-0.5">
              <AomiButton
                variant="secondary"
                size="sm"
                onClick={() => {
                  setOpen(false);
                  safety.retry();
                }}
              >
                Retry
              </AomiButton>
            </div>
          </>
        ) : confirming ? (
          <div
            role="group"
            aria-labelledby="aomi-yolo-confirm-title"
            className="px-2.5 pb-0.5 pt-1"
          >
            <p
              id="aomi-yolo-confirm-title"
              className="text-aomi-danger type-meta font-medium"
            >
              {YOLO_CONFIRM_TITLE}
            </p>
            <p className="text-aomi-muted mt-1 type-meta">
              {YOLO_CONFIRM_BODY}
            </p>
            <div className="mt-3 flex justify-end gap-1.5">
              <AomiButton
                variant="ghost"
                size="sm"
                onClick={() => setConfirming(false)}
              >
                Cancel
              </AomiButton>
              <AomiButton
                variant="danger-fill"
                size="sm"
                onClick={() => apply("yolo")}
              >
                Turn on
              </AomiButton>
            </div>
          </div>
        ) : (
          <>
            <ControlMenuTitle>Guard policy</ControlMenuTitle>
            {locked && (
              <p className="text-aomi-muted px-2.5 pb-1.5 type-label">
                Set after your first message
              </p>
            )}
            <div className="space-y-0.5">
              {TRANSACTION_SAFETY_LEVELS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={item.id === level.id}
                  disabled={safety.busy || locked}
                  onClick={() => choose(item.id)}
                  className={cn(
                    controlMenuItemClass,
                    "hover:bg-aomi-hover disabled:opacity-50 disabled:hover:bg-transparent",
                  )}
                >
                  <span
                    className={cn(
                      controlMenuIconClass,
                      item.danger && "text-aomi-danger",
                    )}
                  >
                    <item.Icon className="size-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span
                      className={cn(
                        "block type-meta font-medium",
                        item.danger && "text-aomi-danger",
                      )}
                    >
                      {item.label}
                    </span>
                    <span className="text-aomi-muted block type-label">
                      {item.description}
                    </span>
                  </span>
                  <ControlMenuCheck selected={item.id === level.id} />
                </button>
              ))}
            </div>
            {safety.error && (
              <p
                role="alert"
                className="text-aomi-danger break-words px-2.5 pt-1.5 type-label"
              >
                {safety.error}
              </p>
            )}
            {accountLevel && (
              <div className="border-aomi-border mt-1.5 flex items-center gap-2 border-t px-2.5 pb-0.5 pt-2 type-meta">
                <span className="text-aomi-muted min-w-0 flex-1 truncate">
                  New chats start on {accountLevel.label}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    requestSettingsOpen("policy");
                  }}
                  className="text-aomi-accent-strong hover:text-aomi-fg shrink-0 font-medium transition-colors"
                >
                  Change
                </button>
              </div>
            )}
          </>
        )}
      </PopoverContent>
    </Popover>
  );
};
