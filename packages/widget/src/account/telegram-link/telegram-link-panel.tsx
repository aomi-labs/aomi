"use client";

import { cn } from "@/lib/cn";
import { ConsentWallets } from "@/account/connections/consent-wallets";
import { useConsentAskModes } from "@/account/connections/consent-wallets-loader";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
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

type Failure = {
  message: string;
  detail?: string;
  /** What [Try again] repeats; none when trying again cannot help. */
  retry?: "preview" | "confirm";
};

/** The official bot enables alerts on first connection. Respect an existing Off choice. */
type Preview = TelegramLinkPreview & { enableAlerts?: boolean };

type PanelState =
  | { step: "loading" }
  | { step: "preview"; preview: Preview }
  | { step: "linking"; preview: Preview }
  | { step: "linked"; result: TelegramLinkResult; preview: Preview }
  | { step: "cancelled" }
  | { step: "error"; failure: Failure; preview?: Preview };

const INVALID = "This link was already used or isn't valid.";
const IN_PROGRESS = "Already connecting.";

const FAILURES: Record<string, string> = {
  link_code_expired: "This link expired. Send /link in the bot again.",
  link_code_used: INVALID,
  link_code_invalid: INVALID,
  invalid_code: INVALID,
  account_has_other_identity:
    "This account already has a different Telegram connected.",
  account_link_busy:
    "A trade from your Telegram account is still being sent. Try again in a minute.",
  link_in_progress: IN_PROGRESS,
  account_merge_in_progress: IN_PROGRESS,
  portal_session_required: "Sign in to Aomi to connect Telegram.",
  rate_limited: "Too many tries. Wait a minute and try again.",
};

/** What a refused request means for the person on the page. */
function telegramLinkFailure(
  error: unknown,
  during: "preview" | "confirm",
): Failure {
  if (!(error instanceof LinkError))
    return { message: "Couldn’t reach Aomi. Try again.", retry: during };
  if (error.error === "identity_already_linked")
    return {
      message: error.sameAccount
        ? "This Telegram is already connected to this account."
        : "This Telegram is already connected.",
    };
  if (error.error === "account_link_busy") {
    const sending = error.inFlight.length;
    return {
      // No trade listed: a reply is still being billed.
      message: sending
        ? FAILURES.account_link_busy!
        : "Your Telegram account is still finishing a reply. Try again in a minute.",
      detail: sending
        ? `${plural(sending, "trade")} still being sent.`
        : undefined,
      retry: "confirm",
    };
  }
  const message = FAILURES[error.error];
  return message
    ? { message, retry: error.error === "rate_limited" ? during : undefined }
    : { message: "Something went wrong. Try again.", retry: during };
}

/** The bot whose `/link` code opened this page, as `@name`. */
const botOf = (preview?: TelegramLinkPreview) => {
  const label = preview?.identity.linked_from?.label;
  return label?.startsWith("@") ? label : undefined;
};

/** What linking changes, one line each. */
function linkLines(preview: TelegramLinkPreview) {
  const { moves } = preview;
  const lines: { key: string; icon: ReactNode; text: string }[] = [];
  if (moves.agent_wallets.length)
    lines.push({
      key: "wallets",
      icon: <WalletIcon />,
      text:
        moves.agent_wallets.length === 1
          ? "The Telegram agent wallet joins this account"
          : "The Telegram agent wallets join this account",
    });
  lines.push({
    key: "chats",
    icon: <ClockIcon />,
    text: moves.scheduled_jobs
      ? `Chats stay in the bot; ${plural(moves.scheduled_jobs, "scheduled task")} ${moves.scheduled_jobs === 1 ? "moves" : "move"} here`
      : "Chats stay in the bot",
  });
  if (moves.pending_trades.cancel)
    lines.push({
      key: "cancel",
      icon: <XCircleIcon />,
      text: `${plural(moves.pending_trades.cancel, "trade")} waiting for approval will be cancelled. Nothing was signed.`,
    });
  return lines;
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
    code
      ? { step: "loading" }
      : { step: "error", failure: { message: INVALID } },
  );
  const [slow, setSlow] = useState(false);
  // The bot's ask modes on this account's wallets, written once the link lands.
  const askModes = useConsentAskModes(client);
  const [cancelling, setCancelling] = useState(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const load = useCallback(() => {
    if (!code) return () => undefined;
    let stale = false;
    setState({ step: "loading" });
    Promise.all([
      client.account.link.previewLink("telegram", code),
      // Only decides the words and the default. Without it, any bot's.
      client.account.alerts.get().catch(() => undefined),
    ]).then(
      ([preview, alerts]) => {
        if (stale) return;
        setState(
          preview.provider === "telegram"
            ? {
                step: "preview",
                preview: {
                  ...preview,
                  enableAlerts:
                    !!alerts?.available &&
                    !(alerts.connected && alerts.level === "off") &&
                    !!alerts.bot_username &&
                    botOf(preview)?.slice(1).toLowerCase() ===
                      alerts.bot_username.toLowerCase(),
                },
              }
            : { step: "error", failure: { message: INVALID } },
        );
      },
      (error: unknown) => {
        if (!stale)
          setState({
            step: "error",
            failure: telegramLinkFailure(error, "preview"),
          });
      },
    );
    return () => {
      stale = true;
    };
  }, [client, code]);
  useEffect(load, [load]);

  const confirm = async (preview: Preview | undefined) => {
    if (!code || !preview) return;
    setState({ step: "linking", preview });
    setSlow(false);
    const timer = setTimeout(() => setSlow(true), 3_000);
    try {
      const result = await client.account.link.confirmLink("telegram", code);
      const bot = preview.identity.linked_from;
      if (bot) await askModes.save(`telegram:${bot.bot_id}`);
      if (mounted.current) setState({ step: "linked", result, preview });
    } catch (error) {
      if (mounted.current)
        setState({
          step: "error",
          failure: telegramLinkFailure(error, "confirm"),
          preview,
        });
    } finally {
      clearTimeout(timer);
    }
  };

  const cancel = async () => {
    if (!code || cancelling) return;
    setCancelling(true);
    try {
      await client.account.link.cancelLink("telegram", code);
      if (mounted.current) setState({ step: "cancelled" });
    } catch (error) {
      if (mounted.current)
        setState({
          step: "error",
          failure: telegramLinkFailure(error, "preview"),
        });
    } finally {
      if (mounted.current) setCancelling(false);
    }
  };

  const preview = "preview" in state ? state.preview : undefined;
  const bot = botOf(preview);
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
  const accountChip = preview ? (
    <span className="rounded-control bg-aomi-surface-2 type-meta max-w-full shrink-0 truncate px-2.5 py-1">
      {preview.account.label}
    </span>
  ) : null;
  const header =
    state.step === "loading"
      ? { title: "Connect Telegram" }
      : pending
        ? {
            title: `Connect Telegram${handle ? ` ${handle}` : ""}?`,
            description: preview?.enableAlerts
              ? "The Aomi bot will send your alerts and approval requests."
              : "Aomi bots will use this account and its agent wallet.",
          }
        : state.step === "linked"
          ? {
              title: "Connected",
              description: `${bot ?? "Your Telegram bots"} now ${bot ? "uses" : "use"} this account.`,
            }
          : state.step === "cancelled"
            ? { title: "Not connected", description: "You can close this tab." }
            : {
                title: state.failure.message,
                description: state.failure.detail,
              };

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
          <div className={cn(sheetBody, "items-center")}>
            {state.step === "loading" ? (
              <WaitingButton>Loading link…</WaitingButton>
            ) : pending ? (
              <>
                <TelegramMark size={36} />
                {accountChip}
                <ul className="type-control flex w-full flex-col gap-1.5">
                  {linkLines(state.preview).map((line) => (
                    <li
                      key={line.key}
                      className="[&_svg]:text-aomi-muted flex items-start gap-2 [&_svg]:mt-0.5 [&_svg]:size-4 [&_svg]:shrink-0"
                    >
                      {line.icon}
                      {line.text}
                    </li>
                  ))}
                </ul>
                {state.preview.identity.linked_from ? (
                  <ConsentWallets
                    client={client}
                    connectionKey={`telegram:${state.preview.identity.linked_from.bot_id}`}
                    name={
                      state.preview.enableAlerts
                        ? "Telegram"
                        : state.preview.identity.linked_from.label
                    }
                    startAskMode={
                      state.preview.enableAlerts ? "ask_client" : undefined
                    }
                    onChange={askModes.onChange}
                  />
                ) : null}
                <SheetFootnote>
                  Only continue if {handle ?? "this Telegram account"} is you.
                </SheetFootnote>
              </>
            ) : state.step === "linked" ? (
              <>
                <TelegramMark size={36} />
                {accountChip}
              </>
            ) : null}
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
              disabled={
                cancelling ||
                (Boolean(state.preview.identity.linked_from) && !askModes.ready)
              }
              onClick={() => void confirm(state.preview)}
            >
              {state.step !== "linking"
                ? "Connect"
                : slow
                  ? "Finishing trades in progress…"
                  : "Connecting…"}
            </AomiButton>
          </SheetFooter>
        ) : state.step === "error" && state.failure.retry ? (
          <SheetFooter>
            <AomiButton onClick={onClose}>Close</AomiButton>
            <AomiButton
              variant="primary"
              onClick={() =>
                state.failure.retry === "confirm" && state.preview
                  ? void confirm(state.preview)
                  : load()
              }
            >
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
