import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowsLeftRightIcon,
  ChatCircleIcon,
  CheckIcon,
  CoinsIcon,
  EyeIcon,
} from "@aomi-labs/widget/icons";
import { useSearchParams } from "@/lib/navigation";
import {
  AomiButton,
  AomiSheet,
  ConsentWalletApprovals,
  ConsentWallets,
  FootnoteLink,
  Notice,
  SheetFootnote,
  SheetHeader,
  SheetFooter,
  sheetBody,
  signOutAndDisconnect,
  accountDisplayName,
  useAomiWalletKit,
  useConfirmDialog,
  useConsentAskModes,
  Disclosure,
} from "@aomi-labs/widget/host-composition";
import { StandalonePage } from "@/components/shell/standalone-page";
import { useOAuthClient } from "./oauth-client-name";
import { createPortalAomi } from "@/lib/portal-client";

export function oauthConsentRedirect(body: unknown): string | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const response = body as Record<string, unknown>;
  return response.redirect === true &&
    typeof response.url === "string" &&
    response.url.length > 0
    ? response.url
    : null;
}

const READ = "Read your chats, transaction plans, wallets and rules.";
/** The budget a spending MCP grant carries; the server's copy is `mcpGrantBudget` (`@aomi-labs/account/policy`). */
const BUDGET =
  "Use up to $20 in Aomi credits per day to prepare transactions for signing. Resets at midnight UTC.";
const SIGN = "Aomi can sign and send trades within your wallet rules.";
const ACT = [
  READ,
  "Chat with Aomi, change wallet settings and request rule changes.",
  BUDGET,
];

/** What each scope lets the client do, in plain words; unknown scopes show as-is. A rung includes the ones below it. */
const SCOPE_LINES: Record<string, string[]> = {
  "aomi:read": [READ],
  "aomi:act": ACT,
  "aomi:execute": [...ACT, SIGN],
  "payments:submit": ["Pay for its own requests"],
  "account:packages:read": ["See your packages and their state"],
  "account:packages:write": ["Turn packages on or off and add private ones"],
  "account:credentials:read": [
    "See which package keys are set, never their values",
  ],
  "account:credentials:write": ["Save and remove package keys"],
  "account:credits:read": ["See your credits"],
  "account:credits:fund": ["Add funds to your account"],
  "account:usage:read": ["See your usage"],
  "account:transaction-safety:read": ["See your trade safety settings"],
  "account:transaction-safety:write": ["Change your trade safety settings"],
  offline_access: ["Stay connected without signing in again."],
  openid: ["Identify your account"],
  profile: ["Read your profile"],
  email: ["Read your email address"],
};

const LADDER = ["aomi:read", "aomi:act", "aomi:execute"];

/** The plain lines for a scope list, once each: one rung, the highest asked for. */
export function scopeLines(scopes: readonly string[]): string[] {
  const top = Math.max(...scopes.map((scope) => LADDER.indexOf(scope)));
  const shown = scopes.filter(
    (scope) => !LADDER.includes(scope) || LADDER.indexOf(scope) === top,
  );
  return [...new Set(shown.flatMap((scope) => SCOPE_LINES[scope] ?? [scope]))];
}

const AGENT_SLUG = /^[a-z0-9][a-z0-9_-]{0,62}\/[a-z0-9][a-z0-9_-]{0,62}$/;

/** The canonical agent named by an agent MCP resource (`/<publisher>/<name>` or `/v1/mcp/<publisher>/<name>`). */
export function consentAgent(resource: string | null): string | undefined {
  if (!resource) return undefined;
  try {
    const { pathname, hostname } = new URL(resource);
    const candidate = pathname.startsWith("/v1/mcp/")
      ? pathname.slice("/v1/mcp/".length)
      : pathname.startsWith("/v1/") &&
          !/^mcp(?:-staging|-rc)?\.aomi\.dev$/.test(hostname)
        ? undefined
        : pathname.slice(1);
    return candidate && AGENT_SLUG.test(candidate) ? candidate : undefined;
  } catch {
    return undefined;
  }
}

export function OAuthConsentClient() {
  const params = useSearchParams();
  const { purpose, ...client } = useOAuthClient(params);
  return (
    <StandalonePage purpose={purpose}>
      <ConsentSheet key={params.toString()} {...client} />
    </StandalonePage>
  );
}

/** Scopes the page says in its own short lines or under Details. */
const SUMMARIZED = [...LADDER, "offline_access"];

/**
 * What the request allows, in the few lines everyone reads. Anything beyond
 * the ladder is listed in full: only wording moves to Details, never a power.
 */
function consentRows(scopes: readonly string[], approvals: string) {
  const rung = Math.max(...scopes.map((scope) => LADDER.indexOf(scope)));
  const signs = rung === 2;
  return [
    ...(rung >= 0
      ? [{ Icon: EyeIcon, text: "Read your chats and wallets" }]
      : []),
    ...(rung >= 1
      ? [
          {
            Icon: ChatCircleIcon,
            text: "Chat with Aomi and manage agent wallets",
          },
          {
            Icon: ArrowsLeftRightIcon,
            text: signs
              ? `Prepare trades. ${approvals}`
              : "Prepare trades. It can’t sign them.",
          },
          {
            Icon: CoinsIcon,
            text: "Spend up to $20 a day on fees. Trades can be larger.",
          },
        ]
      : []),
    ...scopeLines(scopes.filter((scope) => !SUMMARIZED.includes(scope))).map(
      (text) => ({ Icon: CheckIcon, text }),
    ),
  ];
}

/** The same access in full, for whoever opens Details. */
function consentDetails(scopes: readonly string[], noWallet: boolean) {
  const rung = Math.max(...scopes.map((scope) => LADDER.indexOf(scope)));
  return [
    ...(rung >= 0
      ? ["Reads your chats, transaction plans, wallets and rules."]
      : []),
    ...(rung >= 1
      ? [
          "Creates, renames and archives agent wallets. Rule changes need your approval.",
          "Fees come from your Aomi credits. The cap resets at midnight UTC.",
        ]
      : []),
    ...(rung === 2
      ? [
          "Aomi signs and sends trades within your wallet rules. Privy manages agent wallet keys.",
        ]
      : []),
    ...(noWallet && rung >= 0
      ? ["No wallet needed. Add one later in Settings\u00a0→\u00a0Wallets."]
      : []),
    "Disconnect it any time in Settings\u00a0→\u00a0Connections.",
  ];
}

type Outcome =
  | { kind: "restart"; title: string }
  | { kind: "return"; redirect: string; note?: string };

export function ConsentSheet({
  name,
  marks,
  destination,
  verification,
  retry,
}: Omit<ReturnType<typeof useOAuthClient>, "purpose" | "marks"> & {
  marks?: ReturnType<typeof useOAuthClient>["marks"];
}) {
  const params = useSearchParams();
  const kit = useAomiWalletKit();
  const oauthQuery = params.toString();
  const scope = params.get("scope") ?? "";
  const scopes = scope.split(/\s+/).filter(Boolean);
  const agent = consentAgent(params.get("resource"));
  const askOnly = params.getAll("mode").includes("ask");
  const constrained = Boolean(agent || askOnly);
  const clientId = params.get("client_id");
  const connectionKey = `oauth:${clientId}`;
  const client = useMemo(() => createPortalAomi(), []);
  const askModes = useConsentAskModes(client);
  const [outcome, setOutcome] = useState<Outcome>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const locked = useRef(false);
  const { confirm, dialog } = useConfirmDialog();
  const controller = useRef<AbortController | null>(null);
  useEffect(() => {
    const next = new AbortController();
    controller.current = next;
    performance.mark?.("aomi:oauth-review");
    return () => next.abort();
  }, []);

  const handBack = (redirect: string, note?: string) => {
    if (controller.current?.signal.aborted) return;
    setOutcome({ kind: "return", redirect, note });
    if (note) return;
    performance.mark?.("aomi:oauth-callback");
    try {
      window.location.assign(redirect);
    } catch {
      // The manual return stays available if the browser blocks navigation.
    }
  };

  const verified = verification === "verified";
  const decide = async (accept: boolean) => {
    const signal = controller.current?.signal;
    // Without a client there is no request to deny, only a dead link to leave.
    if (!clientId && !accept) {
      setOutcome({ kind: "restart", title: "This link expired" });
      return;
    }
    if (locked.current || !clientId || !signal || (accept && !verified)) return;
    if (!navigator.onLine) {
      setError("You’re offline. Reconnect and try again.");
      return;
    }
    setError(undefined);
    locked.current = true;
    setPending(true);
    performance.mark?.(accept ? "aomi:oauth-allow" : "aomi:oauth-deny");
    let note: string | undefined;
    // A normal grant leaves wallet rules alone unless the user changed some here.
    if (accept && (constrained || askModes.changes.length > 0)) {
      const expires = Number(params.get("exp"));
      if (expires && expires * 1000 <= Date.now()) {
        setOutcome({ kind: "restart", title: "This link expired" });
        return;
      }
      const result = await askModes.save(
        connectionKey,
        AbortSignal.any([signal, AbortSignal.timeout(30_000)]),
      );
      if (signal.aborted) return;
      if (!result.saved) {
        locked.current = false;
        setPending(false);
        setError(
          "Wallet settings didn’t save. Check your connection and try again.",
        );
        return;
      }
      note = result.note;
    }
    const response = await fetch("/api/auth/oauth2/consent", {
      method: "POST",
      headers: { "content-type": "application/json" },
      credentials: "include",
      signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]),
      body: JSON.stringify({
        accept,
        oauth_query: oauthQuery,
        scope,
        expected_account_id: kit.accountUser?.id,
      }),
    }).catch(() => null);
    const body = await response?.json().catch(() => null);
    if (signal.aborted) return;
    const redirect = oauthConsentRedirect(body);
    if (!response?.ok || !redirect) {
      performance.mark?.("aomi:oauth-restart");
      setOutcome({
        kind: "restart",
        title:
          body?.error === "invalid_signature"
            ? "This link expired"
            : body?.error === "account_changed"
              ? "Your account changed"
              : "Couldn’t confirm your decision",
      });
      return;
    }
    handBack(redirect, note);
  };

  if (outcome) {
    const title =
      outcome.kind === "restart"
        ? outcome.title
        : outcome.note
          ? "Wallet approval needed"
          : `Returning to ${name}`;
    return (
      <AomiSheet backdrop={false}>
        <SheetHeader title={title} onClose={() => window.close()} />
        <div className={sheetBody}>
          {outcome.kind === "restart" ? (
            <>
              <SheetFootnote>
                Start a new connection from {name} to review the request again.
              </SheetFootnote>
              <AomiButton onClick={() => window.close()}>
                Close window
              </AomiButton>
            </>
          ) : (
            <>
              {outcome.note && <Notice>{outcome.note}</Notice>}
              <AomiButton
                onClick={() => window.location.assign(outcome.redirect)}
              >
                Return to {name}
              </AomiButton>
            </>
          )}
        </div>
      </AomiSheet>
    );
  }

  const signs = scopes.includes("aomi:execute");
  const staysConnected = scopes.includes("offline_access");
  const { modes } = askModes;
  const approvals =
    askOnly ||
    (!agent && modes?.every(({ ask_mode }) => ask_mode === "ask_aomi"))
      ? "You approve each one."
      : agent || modes
        ? "Approvals are shown below."
        : askModes.ready
          ? "Your saved approvals apply."
          : "";
  const instant = (modes ?? [])
    .filter(({ ask_mode, paused }) => ask_mode === "instant" && !paused)
    .map((wallet) => wallet.name);
  // Allow waits until the page can say who approves trades.
  const waiting = (constrained || signs) && !askModes.ready;
  return (
    <AomiSheet
      backdrop={false}
      className="max-sm:mt-8 max-sm:max-h-[calc(100%-2rem)]"
    >
      <SheetHeader
        marks={marks}
        title={
          <span className="break-words">{`Allow ${name === "Your app" ? "this app" : name}?`}</span>
        }
        description={
          destination || staysConnected ? (
            <>
              {destination ? (
                <span className="block">
                  Returns to{" "}
                  <bdi className="break-all">
                    {destination.replace(/^https:\/\//, "")}
                  </bdi>
                </span>
              ) : null}
              {staysConnected ? (
                <span className="block">
                  Stays connected until you disconnect it
                </span>
              ) : null}
            </>
          ) : undefined
        }
        onClose={() => void decide(false)}
      />
      <div className="type-row flex min-h-0 flex-col overflow-y-auto overscroll-contain px-5 font-normal">
        <div className="type-meta flex flex-wrap items-center justify-between gap-x-3 gap-y-1 pt-1 pb-4">
          <span>
            Signed in as{" "}
            <bdi className="font-medium break-all">
              {accountDisplayName(kit.accountUser)}
            </bdi>
          </span>
          <FootnoteLink
            onClick={async () => {
              if (
                locked.current ||
                !(await confirm({
                  title: "Switch account?",
                  description: "This signs you out. Continue?",
                  confirmLabel: "Sign out",
                })) ||
                locked.current
              )
                return;
              locked.current = true;
              setPending(true);
              void signOutAndDisconnect(kit).catch(() => {
                locked.current = false;
                setPending(false);
                setError("Couldn’t sign out. Try again.");
              });
            }}
          >
            Switch account
          </FootnoteLink>
        </div>
        <ul
          aria-label={`What ${name} can do`}
          className="border-aomi-border flex flex-col gap-3 border-t py-4"
        >
          {consentRows(scopes, approvals).map(({ Icon, text }) => (
            <li key={text} className="flex items-start gap-3">
              <Icon
                aria-hidden
                size={18}
                className="text-aomi-muted mt-px shrink-0"
              />
              <span className="min-w-0 break-words">
                {/* A narrow screen breaks between sentences, not inside one. */}
                {text.split(/(?<=\.) /).map((sentence) => (
                  <span key={sentence} className="mr-1 inline-block">
                    {sentence}
                  </span>
                ))}
              </span>
            </li>
          ))}
        </ul>
        {agent && (
          <p className="pb-4">
            {name} will use {agent} with your Aomi account.
          </p>
        )}
        {constrained ? (
          <div className="w-full pb-4" inert={pending}>
            <ConsentWallets
              client={client}
              connectionKey={connectionKey}
              name={name}
              agent={agent}
              askOnly={askOnly}
              onChange={askModes.onChange}
            />
          </div>
        ) : signs && (verified || verification === "loading") ? (
          <div className="w-full not-empty:pb-4" inert={pending}>
            <ConsentWalletApprovals
              client={client}
              connectionKey={connectionKey}
              name={name}
              onChange={askModes.onChange}
            />
          </div>
        ) : null}
        <div className="border-aomi-border border-t">
          <Disclosure title="Details" className="min-h-11 justify-between">
            <ul className="type-meta text-aomi-muted flex flex-col gap-2 pb-4 text-pretty">
              {consentDetails(scopes, kit.accountWallets?.length === 0).map(
                (line) => (
                  <li key={line}>{line}</li>
                ),
              )}
            </ul>
          </Disclosure>
        </div>
      </div>
      <div className="flex shrink-0 flex-col gap-2 px-5 not-empty:pb-4">
        {verification === "expired" && (
          <Notice>
            This link expired. Start a new connection from your app.
          </Notice>
        )}
        {verification === "failed" && (
          <Notice onRetry={retry}>Couldn’t verify the app.</Notice>
        )}
        {instant.length > 0 && (
          // Many wallets must not push Allow and Deny off a short screen.
          <div className="max-h-[25vh] overflow-y-auto">
            <Notice tone="warning">
              {name} can trade from {instant.join(", ")} without asking you.
            </Notice>
          </div>
        )}
        {error ? <Notice>{error}</Notice> : null}
      </div>
      <SheetFooter>
        {verification === "expired" ? (
          <AomiButton disabled={pending} onClick={() => void decide(false)}>
            Close
          </AomiButton>
        ) : (
          <>
            <AomiButton
              className="flex-1"
              disabled={pending || !clientId}
              onClick={() => void decide(false)}
            >
              Deny
            </AomiButton>
            <AomiButton
              variant="primary"
              disabled={pending || !verified || waiting}
              onClick={() => void decide(true)}
            >
              Allow
            </AomiButton>
          </>
        )}
      </SheetFooter>
      {dialog}
    </AomiSheet>
  );
}
