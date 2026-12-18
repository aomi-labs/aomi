import { useEffect, useMemo, useRef, useState } from "react";
import { useDisplayQuery } from "@aomi-labs/react";
import { CheckIcon } from "@aomi-labs/widget/icons";
import { useSearchParams } from "@/lib/navigation";
import {
  AomiButton,
  AomiSheet,
  ConsentWallets,
  ConnectionMark,
  FootnoteLink,
  SheetAlert,
  SheetFootnote,
  SheetHeader,
  signOutAndDisconnect,
  accountDisplayName,
  useAomiWalletKit,
  useConsentAskModes,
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

const READ = "Read your chats, Builds, wallets and rules";
/** The budget a spending MCP grant carries; the server's copy is `mcpGrantBudget` (`@aomi-labs/account/policy`). */
const BUDGET =
  "Spend up to $20 of your credits per UTC day across this app’s API and MCP requests";
const ACT = [
  READ,
  "Chat with Aomi and change wallet settings or ask for rule changes",
  "Buy a Build's unsigned transactions with your credits",
  BUDGET,
];

/** What each scope lets the client do, in plain words; unknown scopes show as-is. A rung includes the ones below it. */
const SCOPE_LINES: Record<string, string[]> = {
  "aomi:read": [READ],
  "aomi:act": ACT,
  "aomi:execute": [
    ...ACT,
    "Let Aomi sign and send Builds within your wallet rules",
  ],
  "payments:submit": ["Pay for its own requests"],
  "account:packages:read": ["See your packages and their state"],
  "account:packages:write": ["Turn packages on or off and add private ones"],
  "account:credentials:read": [
    "See which package keys are set, never their values",
  ],
  "account:credentials:write": ["Save and remove package keys"],
  "account:credits:read": ["See your credits"],
  "account:credits:fund": ["Top up your credits"],
  "account:usage:read": ["See your usage"],
  "account:transaction-safety:read": ["See your trade safety settings"],
  "account:transaction-safety:write": ["Change your trade safety settings"],
  offline_access: ["Renew access without asking you to sign in again"],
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
    const pathname = new URL(resource).pathname;
    const candidate = pathname.startsWith("/v1/mcp/")
      ? pathname.slice("/v1/mcp/".length)
      : pathname.startsWith("/v1/")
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

/** Optional inspection only. A normal grant never rewrites wallet rules. */
function WalletApprovals({
  client,
  connectionKey,
  name,
}: {
  client: ReturnType<typeof createPortalAomi>;
  connectionKey: string;
  name: string;
}) {
  const [open, setOpen] = useState(false);
  const { data, isError } = useDisplayQuery({
    resource: "account-wallets",
    parameters: ["agent"],
    enabled: open,
    staleTime: 0,
    fetcher: (signal) => client.account.wallets.agentWallets({ signal }),
  });
  const wallets = data?.wallets.filter((wallet) => wallet.archived_at === null);
  return (
    <details
      className="type-meta w-full"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary className="cursor-pointer">Review wallet approvals</summary>
      {isError ? (
        <p role="alert">Couldn’t load approvals. Reopen to retry.</p>
      ) : !wallets ? (
        <p>Loading approvals…</p>
      ) : !wallets.length ? (
        <p>No active agent wallets.</p>
      ) : (
        <ul>
          {wallets.map((wallet) => {
            const mode = wallet.connections.find(
              (entry) => entry.key === connectionKey,
            )?.ask_mode;
            const label =
              mode === "instant"
                ? "Instant"
                : mode === "ask_client"
                  ? `Ask in ${name}`
                  : "Ask on Aomi";
            return (
              <li key={wallet.id}>
                <bdi>{wallet.name}</bdi> · {label}
                {(data?.pause_all || wallet.paused) && " (paused)"}
              </li>
            );
          })}
        </ul>
      )}
    </details>
  );
}

type Outcome =
  | { kind: "restart"; title: string }
  | { kind: "unsaved"; redirect: string }
  | { kind: "return"; redirect: string; note?: string };

export function ConsentSheet({
  name,
  destination,
  verification,
  retry,
}: Omit<ReturnType<typeof useOAuthClient>, "purpose">) {
  const params = useSearchParams();
  const kit = useAomiWalletKit();
  const oauthQuery = params.toString();
  const scope = params.get("scope") ?? "";
  const scopes = scope.split(/\s+/).filter(Boolean);
  const agent = consentAgent(params.get("resource"));
  const askOnly = params.get("mode") === "ask";
  const constrained = Boolean(agent || askOnly);
  const clientId = params.get("client_id");
  const connectionKey = `oauth:${clientId}`;
  const client = useMemo(() => createPortalAomi(), []);
  const askModes = useConsentAskModes(client);
  const [outcome, setOutcome] = useState<Outcome>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const locked = useRef(false);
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
    performance.mark?.("aomi:oauth-callback");
    try {
      window.location.assign(redirect);
    } catch {
      // The manual return stays available if the browser blocks navigation.
    }
  };

  const saveWallets = async (redirect: string) => {
    const { saved, note } = await askModes.save(connectionKey);
    if (saved) return handBack(redirect, note);
    setOutcome({ kind: "unsaved", redirect });
    setPending(false);
  };

  const verified = verification === "verified";
  const decide = async (accept: boolean) => {
    const signal = controller.current?.signal;
    if (locked.current || !clientId || !signal || (accept && !verified)) return;
    if (!navigator.onLine) {
      setError("You’re offline. Reconnect and try again.");
      return;
    }
    setError(undefined);
    locked.current = true;
    setPending(true);
    performance.mark?.(accept ? "aomi:oauth-allow" : "aomi:oauth-deny");
    const response = await fetch("/api/auth/oauth2/consent", {
      method: "POST",
      headers: { "content-type": "application/json" },
      credentials: "include",
      signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]),
      body: JSON.stringify({ accept, oauth_query: oauthQuery, scope }),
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
            : "Couldn’t confirm your decision",
      });
      return;
    }
    if (!accept || !constrained) return handBack(redirect);
    const callback = URL.parse(redirect)?.searchParams;
    if (callback?.has("error") && !callback.has("code"))
      return handBack(redirect);
    await saveWallets(redirect);
  };

  if (outcome) {
    const retry = outcome.kind === "unsaved";
    const title =
      outcome.kind === "restart"
        ? outcome.title
        : retry
          ? "Wallet settings didn’t save"
          : `Returning to ${name}`;
    return (
      <AomiSheet backdrop={false}>
        <SheetHeader title={title} onClose={() => window.close()} />
        <div className="flex flex-col gap-4 px-5 pb-5">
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
              {retry ? (
                <SheetAlert>
                  Save the required settings before returning to {name}.
                </SheetAlert>
              ) : (
                outcome.note && <SheetAlert>{outcome.note}</SheetAlert>
              )}
              <AomiButton
                disabled={retry && pending}
                onClick={() => {
                  if (!retry) return window.location.assign(outcome.redirect);
                  setPending(true);
                  void saveWallets(outcome.redirect);
                }}
              >
                {retry ? "Try again" : `Return to ${name}`}
              </AomiButton>
            </>
          )}
        </div>
      </AomiSheet>
    );
  }

  return (
    <AomiSheet backdrop={false}>
      <SheetHeader
        title={`Allow ${name}?`}
        description={
          agent
            ? `${name} will use ${agent} with your Aomi account.`
            : `${name} will use your Aomi account.`
        }
        onClose={() => void decide(false)}
      />
      <div className="flex min-h-0 flex-col items-center gap-4 overflow-y-auto px-5 pb-4">
        {/* Registration names are caller-controlled. Only brand recognized return origins. */}
        {destination && (
          <ConnectionMark
            kind="ai"
            size={36}
            name={
              ["https://chatgpt.com", "https://claude.ai"].includes(destination)
                ? destination
                : ""
            }
          />
        )}
        {destination && (
          <SheetFootnote>
            Return to <bdi>{destination}</bdi>
          </SheetFootnote>
        )}
        <span className="rounded-control bg-aomi-surface-2 type-meta max-w-full truncate px-2.5 py-1">
          Signed in as <bdi>{accountDisplayName(kit.accountUser)}</bdi>
        </span>
        <ul className="type-control flex w-full flex-col gap-1.5">
          {scopeLines(scopes).map((line) => (
            <li key={line} className="flex items-start gap-2">
              <CheckIcon className="text-aomi-success mt-0.5 size-4 shrink-0" />
              {line === BUDGET ? <strong>{line}</strong> : line}
            </li>
          ))}
        </ul>
        {constrained ? (
          <div className="w-full" inert={pending}>
            <ConsentWallets
              client={client}
              connectionKey={connectionKey}
              name={name}
              agent={agent}
              askOnly={askOnly}
              onChange={askModes.onChange}
            />
          </div>
        ) : scopes.includes("aomi:execute") ? (
          <>
            <SheetFootnote>
              No wallet needed to connect. New connections ask you on Aomi
              before each trade. Existing wallet settings stay in effect,
              including Instant trades without another prompt. Review them in
              Settings → Connections.
            </SheetFootnote>
            <WalletApprovals
              client={client}
              connectionKey={connectionKey}
              name={name}
            />
          </>
        ) : (
          <SheetFootnote>No wallet needed to connect.</SheetFootnote>
        )}
        <SheetFootnote>
          <FootnoteLink
            onClick={() => {
              if (
                locked.current ||
                !window.confirm(
                  "Switching accounts signs you out. Other MCP connections authorized in this session will lose refresh access. Continue?",
                )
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
            Use another account
          </FootnoteLink>
        </SheetFootnote>
      </div>
      <div className="flex shrink-0 flex-col gap-2 px-5 pb-5 pt-1">
        {verification === "expired" && (
          <SheetAlert>
            This link expired. Start a new connection from your app.
          </SheetAlert>
        )}
        {verification === "failed" && (
          <SheetAlert>
            Couldn’t verify the app.{" "}
            <FootnoteLink onClick={retry}>Try again</FootnoteLink>
          </SheetAlert>
        )}
        {error ? <SheetAlert>{error}</SheetAlert> : null}
        <AomiButton
          variant="primary"
          className="h-10 w-full"
          disabled={pending || !verified || (constrained && !askModes.ready)}
          onClick={() => void decide(true)}
        >
          Allow
        </AomiButton>
        <AomiButton
          className="h-10 w-full"
          disabled={pending || !clientId}
          onClick={() => void decide(false)}
        >
          Deny
        </AomiButton>
      </div>
    </AomiSheet>
  );
}
