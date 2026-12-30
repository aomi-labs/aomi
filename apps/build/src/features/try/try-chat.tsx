import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Aomi, type AomiPackage } from "@aomi-labs/client";
import { useAomiDisplayCache, useAomiRuntime } from "@aomi-labs/react";
import { AomiFrame } from "@aomi-labs/widget/frame";
import {
  accountDisplayName,
  aomiButton,
  PackageNotice,
  PackageTile,
  requestCapabilityMention,
  requestWalletPickerOpen,
  signOutAndDisconnect,
  useAomiWalletKit,
  useWalletPicker,
  WalletPicker,
  WalletPickerProvider,
  WidgetScope,
} from "@aomi-labs/widget/host-composition";
import {
  AomiButton,
  LoadingRows,
  Menu,
  Notice,
} from "@aomi-labs/widget/controls";
import {
  ArrowSquareOutIcon,
  PencilSimpleLineIcon,
  SignOutIcon,
  WalletIcon,
} from "@aomi-labs/widget/icons";

import { AomiAccount } from "@/components/aomi-account";
import {
  issueCode,
  shortName,
  type ModelCost,
} from "@/features/packages/client";
import { AgentMark, Dim } from "@/features/packages/ui";

const CHAT = process.env.NEXT_PUBLIC_CHAT_URL ?? "";
const MAIN = "aomi/main";
const aomi = new Aomi({ baseUrl: "", guest: false });

/** An agent's own page in Chat. */
export const agentPageUrl = (id: string) => `${CHAT}/agent/${id}`;

type Subject = {
  id: string;
  name: string;
  mark: ReactNode;
  /** The agent that answers. */
  agent: string;
  /** A package to tag in the first message. */
  tag?: string;
  /** Said before anyone signs in. */
  intro: string;
  /** Who the turns are charged to. */
  cost: string;
};

const OWN_COST = "Turns use your own Aomi account.";

/** Chat with an agent on its own Build page, as people get it. */
export function TryAgent({
  id,
  name,
  modelCost,
}: {
  id: string;
  name: string;
  modelCost?: ModelCost;
}) {
  return (
    <AomiAccount agent={id}>
      <TryPanel
        subject={{
          id,
          name,
          mark: <AgentMark id={id} size={48} />,
          agent: id,
          intro: `Chat with ${name} exactly as people get it.`,
          cost:
            modelCost === "builder"
              ? "You pay for this agent’s turns, here and for everyone."
              : OWN_COST,
        }}
        href={agentPageUrl(id)}
      />
    </AomiAccount>
  );
}

/**
 * Try a package in Aomi's main agent. A package no one else can see yet is
 * first added to the builder's own Library with a code, as anyone would.
 */
export function TryPackage({
  id,
  name,
  iconUrl,
}: {
  id: string;
  name: string;
  iconUrl: string | null;
}) {
  return (
    <AomiAccount agent={MAIN}>
      <TryPanel
        subject={{
          id,
          name,
          mark: <PackageTile id={id} iconUrl={iconUrl} size="detail" />,
          agent: MAIN,
          tag: id,
          intro: `Use ${name} in a chat with Aomi’s main agent.`,
          cost: OWN_COST,
        }}
        href={CHAT}
      />
    </AomiAccount>
  );
}

function TryPanel({ subject, href }: { subject: Subject; href: string }) {
  const wallet = useAomiWalletKit();
  const owner = wallet.accountGuest ? undefined : wallet.accountUser?.id;
  // Another agent or package is another chat, as another account is.
  const key = `${owner} ${subject.id}`;
  const loading =
    wallet.isReady === false || wallet.accountStatus === "loading";
  return (
    <section
      aria-label={`Try ${subject.name}`}
      className="border-aomi-border bg-aomi-bg rounded-card overflow-hidden border"
    >
      {loading ? (
        <LoadingRows
          label="Loading your Aomi account"
          rows={3}
          className="p-6"
        />
      ) : !owner ? (
        <WidgetScope>
          <WalletPickerProvider>
            <SignIn subject={subject} />
          </WalletPickerProvider>
        </WidgetScope>
      ) : subject.tag ? (
        <PackageGate
          key={key}
          subject={subject}
          owner={owner}
          tag={subject.tag}
        >
          <TryFrame key={key} subject={subject} href={href} />
        </PackageGate>
      ) : (
        <TryFrame key={key} subject={subject} href={href} />
      )}
    </section>
  );
}

/** The chat's frame has its own sign-in sheet; before it, this one does. */
function SignIn({ subject }: { subject: Subject }) {
  const { openPicker } = useWalletPicker();
  return (
    <>
      <Start subject={subject}>
        <AomiButton variant="primary" size="lg" onClick={() => openPicker()}>
          Sign in to Aomi
        </AomiButton>
      </Start>
      <WalletPicker />
    </>
  );
}

/** What stands where the chat will be until it can start. */
function Start({
  subject,
  children,
}: {
  subject: Subject;
  children: ReactNode;
}) {
  return (
    <div className="mx-auto flex max-w-[400px] flex-col items-center gap-4 px-6 py-16 text-center">
      {subject.mark}
      <div className="flex flex-col gap-1">
        <h2 className="type-section-page">Try {subject.name}</h2>
        <p className="type-row text-aomi-muted font-normal text-balance">
          {subject.intro} {subject.cost}
        </p>
      </div>
      {children}
    </div>
  );
}

/** Holds the chat until the package is on in the builder's own Library. */
function PackageGate({
  subject,
  owner,
  tag,
  children,
}: {
  subject: Subject;
  owner: string;
  tag: string;
  children: ReactNode;
}) {
  const query = useQueryClient();
  const key = useMemo(() => ["try-package", owner, tag], [owner, tag]);
  const library = useQuery({
    queryKey: key,
    queryFn: async ({ signal }) =>
      (await aomi.account.packages.list({ signal })).packages.find(
        (row) => row.id === tag,
      ) ?? null,
  });
  const [asking, setAsking] = useState<AomiPackage | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (step: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await step();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "It did not turn on.");
    } finally {
      setBusy(false);
    }
  };
  const turnOn = async (row: AomiPackage, accept?: boolean) => {
    const next = await aomi.account.packages.setChoice(row.package_id, true, {
      account: owner,
      accept,
    });
    query.setQueryData(key, next);
  };
  const start = () =>
    run(async () => {
      const row =
        library.data ??
        (await aomi.account.packages.activate(
          (await issueCode(shortName(tag))).code,
          { account: owner },
        ));
      query.setQueryData(key, row);
      if (row.enabled) return;
      if (row.needs_consent) setAsking(row);
      else await turnOn(row);
    });

  if (library.isPending)
    return (
      <LoadingRows label="Loading your Library" rows={3} className="p-6" />
    );
  if (library.error)
    return (
      <Notice className="m-4" onRetry={() => void library.refetch()}>
        {library.error.message}
      </Notice>
    );
  if (library.data?.enabled) return children;
  return (
    <Start subject={subject}>
      <AomiButton
        variant="primary"
        size="lg"
        busy={busy}
        onClick={() => void start()}
      >
        Turn on and try
      </AomiButton>
      <p className="type-meta text-aomi-muted">
        Adds it to your own Library. No one else sees it.
      </p>
      {error ? <Notice>{error}</Notice> : null}
      <PackageNotice
        row={asking}
        onCancel={() => setAsking(null)}
        onConfirm={(row) => {
          setAsking(null);
          void run(() => turnOn(row, true));
        }}
      />
    </Start>
  );
}

const suggestions: string[] = [];

function TryFrame({ subject, href }: { subject: Subject; href: string }) {
  const [chat, setChat] = useState(0);
  const controls = useMemo(
    () => ({
      hideApiKey: true,
      hideNetwork: true,
      hideWallet: true,
      routing: subject.tag ? {} : { defaultAgent: subject.agent },
    }),
    [subject.agent, subject.tag],
  );
  const target = useMemo(
    () => (subject.tag ? undefined : { agent: subject.agent }),
    [subject.agent, subject.tag],
  );
  return (
    <div className="flex h-[calc(100dvh-16.5rem)] min-h-[480px] flex-col">
      <header className="border-aomi-border flex h-12 shrink-0 items-center justify-between gap-3 border-b px-2">
        <div className="flex min-w-0 items-center gap-2">
          <AccountMenu />
          <span className="truncate max-md:hidden">
            <Dim>{subject.cost}</Dim>
          </span>
        </div>
        <div className="flex items-center gap-1">
          <AomiButton
            size="sm"
            variant="ghost"
            onClick={() => setChat((last) => last + 1)}
          >
            <PencilSimpleLineIcon />
            <span className="max-md:sr-only">New chat</span>
          </AomiButton>
          <a
            href={href}
            target="_blank"
            rel="noreferrer"
            className={aomiButton({ size: "sm", variant: "ghost" })}
          >
            <ArrowSquareOutIcon />
            <span className="max-md:sr-only">Open in Chat</span>
          </a>
        </div>
      </header>
      <div className="min-h-0 flex-1">
        <AomiFrame.Root
          key={chat}
          backendUrl="/"
          agent={subject.tag ? null : subject.agent}
          agentTarget={target}
          accountSessionAvailable
          persistThread={false}
          showSidebar={false}
          walletPosition={null}
          width="100%"
          height="100%"
          className="rounded-none border-0 shadow-none"
        >
          {subject.tag ? <TagPackage id={subject.tag} /> : null}
          <AomiFrame.Composer
            withControl
            welcomeTitle={subject.tag ? `Try ${subject.name}` : undefined}
            suggestions={suggestions}
            controlBarProps={controls}
          />
        </AomiFrame.Root>
      </div>
    </div>
  );
}

/** Whose Aomi account this chat runs on. */
function AccountMenu() {
  const wallet = useAomiWalletKit();
  const [failed, setFailed] = useState(false);
  const name = accountDisplayName(wallet.accountUser);
  return (
    <Menu
      look="ghost"
      label={`Aomi account ${name}`}
      trigger={failed ? "Sign out failed. Try again." : name}
      options={[
        {
          id: "wallet",
          label: "Add a wallet",
          leading: <WalletIcon />,
          onSelect: () => requestWalletPickerOpen(),
        },
        {
          id: "sign-out",
          label: "Sign out",
          leading: <SignOutIcon />,
          onSelect: () => {
            setFailed(false);
            signOutAndDisconnect(wallet).catch(() => setFailed(true));
          },
        },
      ]}
    />
  );
}

/** Tags the package in a new chat's message box, once. The request names the
 * chat, so it waits for that chat's composer, which mounts after this. */
function TagPackage({ id }: { id: string }) {
  const frame = useAomiDisplayCache()?.client;
  const thread = useAomiRuntime().currentThreadId;
  const tagged = useRef(false);
  useEffect(() => {
    if (!frame || tagged.current) return;
    tagged.current = true;
    requestCapabilityMention({ kind: "package", id, thread }, frame);
  }, [frame, id, thread]);
  return null;
}
