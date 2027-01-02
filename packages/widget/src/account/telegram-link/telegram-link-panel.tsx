"use client";

import { cn } from "@/lib/cn";
import {
  ConsentWallets,
  type ConsentWalletsState,
} from "@/account/connections/consent-wallets";
import { useReducer, useEffect, useState } from "react";
import {
  ClockIcon,
  PaperPlaneTiltIcon,
  WalletIcon,
  XCircleIcon,
} from "@/icons/ui-icons";
import {
  LinkError,
  type AccountTransport,
  type TelegramLinkPreview,
  type TelegramLinkResult,
} from "@aomi-labs/client";
import { AomiButton, aomiButton } from "@/ui/aomi/button";
import { SheetFooter, SheetHeader, sheetBody } from "@/ui/aomi/aomi-sheet";
import { SheetStack } from "@/ui/aomi/sheet-stack";
import { SheetFootnote, WaitingButton } from "@/wallet/picker/sheet-parts";
import { TelegramMark } from "@/wallet/wallet-brands";
import { plural } from "@/lib/format";

export type TelegramLinkPanelProps = {
  /** A portal-session client; the link routes refuse every other credential. */
  client: { account: AccountTransport };
  /** The `/link` code from the page URL; null when it is malformed. */
  code: string | null;
  /** The header's close button once nothing is pending (pending, it cancels). */
  onClose: () => void;
};

type PanelState =
  | { step: "loading" }
  | { step: "preview"; preview: TelegramLinkPreview }
  | { step: "linking"; preview: TelegramLinkPreview }
  | { step: "linked"; result: TelegramLinkResult; preview: TelegramLinkPreview }
  | { step: "cancelled" }
  | {
      step: "error";
      title: string;
      description?: string;
      retry?: boolean;
      preview?: TelegramLinkPreview;
    };

const INVALID = "This link was already used or isn't valid.";
const IN_PROGRESS = "Already connecting.";

const FAILURES: Record<string, string> = {
  link_code_expired: "This link expired. Send /link in the bot again.",
  link_code_used: INVALID,
  link_code_invalid: INVALID,
  invalid_code: INVALID,
  account_has_other_identity:
    "This account already has a different Telegram connected.",
  link_in_progress: IN_PROGRESS,
  account_merge_in_progress: IN_PROGRESS,
  portal_session_required: "Sign in to Aomi to connect Telegram.",
  rate_limited: "Too many tries. Wait a minute and try again.",
};

/** What a refused request means for the person on the page. */
function linkErrorState(
  error: unknown,
  preview?: TelegramLinkPreview,
): PanelState {
  const failure = (
    title: string,
    retry = false,
    description?: string,
  ): PanelState => ({ step: "error", preview, title, retry, description });
  if (!(error instanceof LinkError))
    return failure(
      preview
        ? "Couldn’t verify the connection. Check Telegram in Settings."
        : "Couldn’t reach Aomi. Try again.",
      true,
    );
  const { error: code, status } = error;
  if (code === "identity_already_linked")
    return failure(
      error.sameAccount
        ? "This Telegram is already connected to this account."
        : "This Telegram is already connected.",
    );
  if (code === "account_link_busy") {
    const sending = error.inFlight.length;
    return sending
      ? failure(
          "A trade from your Telegram account is still being sent. Try again in a minute.",
          true,
          `${plural(sending, "trade")} still being sent.`,
        )
      : failure(
          "Your Telegram account is still finishing a reply. Try again in a minute.",
          true,
        );
  }
  if (!preview && status === 409 && code === "link_choices_changed")
    return failure(
      "This link is out of date. Manage alerts in Aomi Settings → Connections → Telegram.",
    );
  const title = FAILURES[code];
  if (title) return failure(title, code === "rate_limited");
  return failure(
    preview && status === 409
      ? "Review the latest wallet settings before connecting."
      : "Something went wrong. Try again.",
    true,
  );
}

function LinkChanges({ moves }: Pick<TelegramLinkPreview, "moves">) {
  const {
    agent_wallets,
    scheduled_jobs,
    pending_trades: { cancel },
  } = moves;
  const line =
    "[&_svg]:text-aomi-muted flex items-start gap-2 [&_svg]:mt-0.5 [&_svg]:size-4 [&_svg]:shrink-0";
  return (
    <ul className="type-control flex w-full flex-col gap-1.5">
      {!!agent_wallets.length && (
        <li className={line}>
          <WalletIcon />
          {agent_wallets.length === 1
            ? "The Telegram agent wallet joins this account"
            : "The Telegram agent wallets join this account"}
        </li>
      )}
      <li className={line}>
        <ClockIcon />
        {scheduled_jobs
          ? `Chats stay in the bot; ${plural(scheduled_jobs, "scheduled task")} ${scheduled_jobs === 1 ? "moves" : "move"} here`
          : "Chats stay in the bot"}
      </li>
      {!!cancel && (
        <li className={line}>
          <XCircleIcon />
          {`${plural(cancel, "trade")} waiting for approval will be cancelled. Nothing was signed.`}
        </li>
      )}
    </ul>
  );
}

/**
 * The `/link/telegram` page's sheet: Connect Telegram @x? with what it changes,
 * then Linked (back to the bot). Loading → preview | error; Link → linking →
 * linked | error.
 */
export function TelegramLinkPanel({
  client,
  code,
  onClose,
}: TelegramLinkPanelProps) {
  const [state, setState] = useState<PanelState>(() =>
    code ? { step: "loading" } : { step: "error", title: INVALID },
  );
  const [choices, setChoices] = useState<ConsentWalletsState>();
  const [slow, setSlow] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [attempt, retry] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (!code) return;
    let stale = false;
    setChoices(undefined);
    setState({ step: "loading" });
    client.account.link.previewLink("telegram", code).then(
      (preview) => {
        if (stale) return;
        setState(
          preview.provider === "telegram" &&
            preview.identity.atomic_wallet_choices === true &&
            !!preview.identity.linked_from &&
            !!preview.identity.wallets
            ? { step: "preview", preview }
            : {
                step: "error",
                title: "Couldn’t verify wallet settings.",
                retry: true,
              },
        );
      },
      (error: unknown) => {
        if (!stale) setState(linkErrorState(error));
      },
    );
    return () => {
      stale = true;
    };
  }, [client, code, attempt]);

  const confirm = async (preview: TelegramLinkPreview) => {
    if (!code || !choices?.ready) return;
    setState({ step: "linking", preview });
    setSlow(false);
    const timer = setTimeout(() => setSlow(true), 3_000);
    try {
      const result = await client.account.link.confirmLink("telegram", code, {
        enable_alerts: preview.identity.enable_alerts === true,
        wallet_choices: choices.update?.wallets ?? [],
      });
      setState({ step: "linked", result, preview });
    } catch (error) {
      setState(linkErrorState(error, preview));
    } finally {
      clearTimeout(timer);
    }
  };

  const cancel = async () => {
    if (!code || cancelling) return;
    setCancelling(true);
    try {
      await client.account.link.cancelLink("telegram", code);
      setState({ step: "cancelled" });
    } catch (error) {
      setState(linkErrorState(error));
    } finally {
      setCancelling(false);
    }
  };

  const preview = "preview" in state ? state.preview : undefined;
  const label = preview?.identity.linked_from?.label;
  const bot = label?.startsWith("@") ? label : undefined;
  const backToBot = bot ? (
    <a
      href={`https://t.me/${bot.slice(1)}`}
      data-variant="primary"
      className={cn(aomiButton({ variant: "primary" }), "h-10")}
    >
      <PaperPlaneTiltIcon />
      Back to {bot}
    </a>
  ) : null;
  const pending = state.step === "preview" || state.step === "linking";
  const handle = preview?.identity.username
    ? `@${preview.identity.username}`
    : null;
  const header =
    state.step === "loading"
      ? { title: "Connect Telegram" }
      : pending
        ? {
            title: `Connect Telegram${handle ? ` ${handle}` : ""}?`,
            description: preview?.identity.enable_alerts
              ? "The Aomi bot will send your alerts and approval requests."
              : "Aomi bots will use this account and its agent wallet.",
          }
        : state.step === "linked"
          ? {
              title: "Connected",
              description: state.result.identity.enable_alerts
                ? "Telegram alerts are on."
                : state.preview.identity.enable_alerts
                  ? "Telegram is connected. Alerts are off."
                  : `${bot ?? "Your Telegram bots"} now ${bot ? "uses" : "use"} this account.`,
            }
          : state.step === "cancelled"
            ? { title: "Not connected", description: "You can close this tab." }
            : state;

  return (
    <SheetStack
      depth={state.step === "loading" || pending ? 0 : 1}
      backdrop={false}
    >
      <SheetHeader
        title={header.title}
        description={header.description}
        onClose={pending ? () => void cancel() : onClose}
      />
      <section
        aria-label="Connect Telegram"
        data-telegram-link={state.step}
        className="flex min-h-0 flex-col"
      >
        {state.step === "loading" || pending || state.step === "linked" ? (
          <div
            className={cn(sheetBody, "items-center")}
            inert={state.step === "linking"}
          >
            {state.step === "loading" ? (
              <WaitingButton>Loading link…</WaitingButton>
            ) : (
              <>
                <TelegramMark size={36} />
                <span className="rounded-control bg-aomi-surface-2 type-meta max-w-full shrink-0 truncate px-2.5 py-1">
                  {state.preview.account.label}
                </span>
              </>
            )}
            {pending && (
              <>
                <LinkChanges moves={state.preview.moves} />
                {state.preview.identity.linked_from ? (
                  <ConsentWallets
                    client={client}
                    name={
                      state.preview.identity.enable_alerts
                        ? "Telegram"
                        : state.preview.identity.linked_from.label
                    }
                    linkWallets={state.preview.identity.wallets}
                    onChange={setChoices}
                  />
                ) : null}
                <SheetFootnote>
                  Only continue if {handle ?? "this Telegram account"} is you.
                </SheetFootnote>
              </>
            )}
          </div>
        ) : null}
        {pending ? (
          <SheetFooter>
            <AomiButton
              disabled={state.step === "linking" || cancelling}
              onClick={() => void cancel()}
            >
              Cancel
            </AomiButton>
            <AomiButton
              variant="primary"
              busy={state.step === "linking"}
              disabled={cancelling || !choices?.ready}
              onClick={() => void confirm(state.preview)}
            >
              {state.step !== "linking"
                ? "Connect"
                : slow
                  ? "Finishing trades in progress…"
                  : "Connecting…"}
            </AomiButton>
          </SheetFooter>
        ) : state.step === "error" && state.retry ? (
          <SheetFooter>
            <AomiButton onClick={onClose}>Close</AomiButton>
            <AomiButton variant="primary" onClick={retry}>
              Try again
            </AomiButton>
          </SheetFooter>
        ) : backToBot && (state.step === "linked" || state.step === "error") ? (
          <SheetFooter>{backToBot}</SheetFooter>
        ) : null}
      </section>
    </SheetStack>
  );
}
