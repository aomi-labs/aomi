import { useMemo, useState } from "react";
import { CheckCircleIcon, CheckIcon } from "@aomi-labs/widget/icons";
import { useSearchParams } from "@/lib/navigation";
import { authClient } from "@aomi-labs/widget/browser-auth";
import {
  AomiButton,
  AomiSheet,
  ConnectionMark,
  ConsentWallets,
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
import { useOAuthClientName } from "./oauth-client-name";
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
export const BUDGET = "Spend up to $20/day of your credits";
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
  "aomi:execute": [...ACT, "Let Aomi sign and send Builds within your wallet rules"],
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
  offline_access: [],
  openid: [],
  profile: [],
  email: [],
};

const LADDER = ["aomi:read", "aomi:act", "aomi:execute"];

/** The plain lines for a scope list, once each: one rung, the highest asked for. */
export function scopeLines(scopes: readonly string[]): string[] {
  const top = Math.max(...scopes.map((scope) => LADDER.indexOf(scope)));
  const shown = scopes.filter((scope) => !LADDER.includes(scope) || LADDER.indexOf(scope) === top);
  return [...new Set(shown.flatMap((scope) => SCOPE_LINES[scope] ?? [scope]))];
}

/** Scopes a guest account may grant. */
const GUEST_SCOPES = new Set([...LADDER, "offline_access"]);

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

/** Better Auth's consent page: Allow <Client>? in the wallet popup's sheet. */
export function OAuthConsentClient() {
  const name = useOAuthClientName(useSearchParams());
  return (
    <StandalonePage
      guest
      purpose={{
        icon: <ConnectionMark kind="app" name={name} size={16} />,
        text: `To connect ${name} to your account`,
      }}
    >
      <ConsentSheet name={name} />
    </StandalonePage>
  );
}

export function ConsentSheet({ name }: { name: string }) {
  const params = useSearchParams();
  const kit = useAomiWalletKit();
  const { data: session } = authClient.useSession();
  // Better Auth redirects here with the complete signed OAuth request in its
  // query string; the consent endpoint validates it before reading anything.
  const oauthQuery = params.toString();
  const guest = session?.user.isAnonymous === true;
  const scopes = useMemo(() => {
    const requested = (params.get("scope") ?? "").split(/\s+/).filter(Boolean);
    return guest
      ? requested.filter((scope) => GUEST_SCOPES.has(scope))
      : requested;
  }, [params, guest]);
  const lines = scopeLines(scopes);
  const [pending, setPending] = useState(false);
  // Where to hand back once connected.
  const [connected, setConnected] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The signed request outlived its `exp`; only a fresh authorize can sign another.
  const [expired, setExpired] = useState(false);
  // The grant went through but the wallet settings did not: where to go next.
  const [unsaved, setUnsaved] = useState<string | null>(null);
  const [note, setNote] = useState<string>();
  const client = useMemo(() => createPortalAomi(), []);
  const resource = params.get("resource");
  const agent = consentAgent(resource);
  const agentName = agent?.split("/").at(-1);
  const askOnly = params.get("mode") === "ask";
  const clientId = params.get("client_id");
  // The ask modes to write once the grant is made; Allow waits until they load.
  const askModes = useConsentAskModes(client);
  const connectionKey = clientId ? `oauth:${clientId}` : undefined;

  const decide = async (accept: boolean) => {
    if (!oauthQuery) return setError("This request is incomplete.");
    setPending(true);
    setError(null);
    const response = await fetch("/api/auth/oauth2/consent", {
      method: "POST",
      headers: { "content-type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        accept,
        oauth_query: oauthQuery,
        // The signed request already passed the server policy; the route
        // validates this scope again before minting.
        scope: scopes.join(" "),
      }),
    }).catch(() => null);
    const body: unknown = await response?.json().catch(() => null);
    const redirect = oauthConsentRedirect(body);
    if (!response?.ok || !redirect) {
      if ((body as { error?: unknown } | null)?.error === "invalid_signature")
        setExpired(true);
      else setError("That didn’t go through. Try again.");
      setPending(false);
      return;
    }
    if (!accept) return window.location.assign(redirect);
    await saveWallets(redirect);
  };

  /**
   * Write the wallet settings for the new grant, then hand back. A failure is
   * never shown as success; the backend keeps the connection on Ask meanwhile.
   */
  const saveWallets = async (redirect: string) => {
    setPending(true);
    const { saved, note } =
      guest || !connectionKey
        ? { saved: true }
        : await askModes.save(connectionKey);
    setPending(false);
    setNote(note);
    if (!saved) return setUnsaved(redirect);
    setUnsaved(null);
    // Show "connected" for a moment before handing back to the client; a
    // note waits to be read.
    setConnected(redirect);
    if (!note) setTimeout(() => window.location.assign(redirect), 1200);
  };

  if (expired)
    return (
      <AomiSheet backdrop={false}>
        <SheetHeader
          title="This link expired"
          description={`Start again to connect ${name}.`}
          onClose={() => window.close()}
        />
        <div className="flex flex-col gap-4 px-5 pb-5">
          {/* The same request back to authorize, which signs a fresh one. */}
          <AomiButton
            variant="primary"
            className="h-10 w-full"
            onClick={() =>
              window.location.assign(`/api/auth/oauth2/authorize?${oauthQuery}`)
            }
          >
            Start again
          </AomiButton>
          <SheetFootnote>
            If {name} stopped waiting, connect from {name} again.
          </SheetFootnote>
        </div>
      </AomiSheet>
    );

  if (unsaved)
    return (
      <AomiSheet backdrop={false}>
        <SheetHeader
          title={`${name} is connected`}
          description="Its wallet settings didn’t save."
          onClose={() => window.close()}
        />
        <div className="flex flex-col gap-4 px-5 pb-5">
          <SheetAlert>
            {name} is connected, but its wallet settings didn’t save. Set them
            in Settings → Connections.{note ? ` (${note})` : null}
          </SheetAlert>
          <AomiButton
            variant="primary"
            className="h-10 w-full"
            disabled={pending}
            onClick={() => void saveWallets(unsaved)}
          >
            Try again
          </AomiButton>
          <SheetFootnote>
            Until then it asks before every trade.{" "}
            <FootnoteLink onClick={() => window.location.assign(unsaved)}>
              Go back to {name}
            </FootnoteLink>
          </SheetFootnote>
        </div>
      </AomiSheet>
    );

  if (connected)
    return (
      <AomiSheet backdrop={false}>
        <SheetHeader
          title={`${name} is connected`}
          description={`Go back to ${name}. You can close this tab.`}
          onClose={() => window.close()}
        />
        <div className="flex flex-col items-center gap-4 px-5 pb-5">
          <CheckCircleIcon
            className="text-aomi-success size-12"
          />
          {note ? <SheetAlert>{note}</SheetAlert> : null}
          <SheetFootnote>
            Change which wallets it may use in Settings → Connections.
            {note ? (
              <>
                {" "}
                <FootnoteLink onClick={() => window.location.assign(connected)}>
                  Go back to {name}
                </FootnoteLink>
              </>
            ) : null}
          </SheetFootnote>
        </div>
      </AomiSheet>
    );

  return (
    <AomiSheet backdrop={false}>
      <SheetHeader
        title={`Allow ${name}?`}
        description={
          agentName
            ? `${name} will use ${agentName.charAt(0).toUpperCase()}${agentName.slice(1)} with your Aomi account.`
            : `${name} will use your Aomi account.`
        }
        onClose={() => void decide(false)}
      />
      <div className="flex min-h-0 flex-col items-center gap-4 overflow-y-auto px-5 pb-4">
        <ConnectionMark kind="app" name={name} size={36} />
        <span className="rounded-control bg-aomi-surface-2 type-meta max-w-full truncate px-2.5 py-1">
          {guest ? "Guest account" : accountDisplayName(kit.accountUser)}
        </span>
        <ul className="type-control flex w-full flex-col gap-1.5">
          {lines.map((line) => (
            <li key={line} className="flex items-start gap-2">
              <CheckIcon className="text-aomi-success mt-0.5 size-4 shrink-0" />
              {line}
            </li>
          ))}
        </ul>
        {guest ? null : (
          <ConsentWallets
            client={client}
            connectionKey={connectionKey}
            name={name}
            agent={agent}
            askOnly={askOnly}
            onChange={askModes.onChange}
          />
        )}
        <SheetFootnote>
          Not you?{" "}
          <FootnoteLink
            onClick={() =>
              void signOutAndDisconnect(kit).catch(() => undefined)
            }
          >
            Use another account
          </FootnoteLink>
        </SheetFootnote>
      </div>
      {/* Outside the scroll area, so the choice is always reachable. */}
      <div className="flex shrink-0 flex-col gap-2 px-5 pb-5 pt-1">
        {error ? <SheetAlert>{error}</SheetAlert> : null}
        <AomiButton
          variant="primary"
          className="h-10 w-full"
          disabled={pending || (!guest && !askModes.ready)}
          onClick={() => void decide(true)}
        >
          Allow
        </AomiButton>
        <AomiButton
          className="h-10 w-full"
          disabled={pending}
          onClick={() => void decide(false)}
        >
          Deny
        </AomiButton>
      </div>
    </AomiSheet>
  );
}
