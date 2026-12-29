import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Aomi, type AomiPackage } from "@aomi-labs/client";
import { useAomiDisplayCache } from "@aomi-labs/react";
import { AomiFrame } from "@aomi-labs/widget/frame";
import {
  aomiButton,
  PackageNotice,
  PackageTile,
  requestCapabilityMention,
  requestWalletPickerOpen,
  useAomiWalletKit,
} from "@aomi-labs/widget/host-composition";
import { AomiButton, LoadingRows, Notice } from "@aomi-labs/widget/controls";
import {
  ArrowSquareOutIcon,
  PencilSimpleLineIcon,
} from "@aomi-labs/widget/icons";

import { AomiAccount } from "@/components/aomi-account";
import { issueCode, shortName } from "@/features/packages/client";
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
};

/** Chat with an agent on its own Build page, as people get it. */
export function TryAgent({ id, name }: { id: string; name: string }) {
  return (
    <AomiAccount agent={id}>
      <TryPanel
        subject={{
          id,
          name,
          mark: <AgentMark id={id} size={48} />,
          agent: id,
          intro: `Chat with ${name} exactly as people get it. Turns use your own Aomi credits.`,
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
          intro: `Use ${name} in a chat with Aomi’s main agent. Turns use your own Aomi credits.`,
        }}
        href={CHAT}
      />
    </AomiAccount>
  );
}

function TryPanel({ subject, href }: { subject: Subject; href: string }) {
  const wallet = useAomiWalletKit();
  const owner = wallet.accountGuest ? undefined : wallet.accountUser?.id;
  const loading =
    wallet.isReady === false || wallet.accountStatus === "loading";
  return (
    <section
      aria-label={`Try ${subject.name}`}
      className="border-aomi-border bg-aomi-bg rounded-card flex h-[min(76vh,780px)] min-h-[480px] flex-col overflow-hidden border"
    >
      {loading ? (
        <LoadingRows label="Loading your Aomi account" rows={3} className="p-6" />
      ) : !owner ? (
        <Start subject={subject}>
          <AomiButton variant="primary" size="lg" onClick={requestWalletPickerOpen}>
            Sign in to Aomi
          </AomiButton>
        </Start>
      ) : subject.tag ? (
        <PackageGate key={owner} subject={subject} owner={owner} tag={subject.tag}>
          <TryFrame key={owner} subject={subject} href={href} />
        </PackageGate>
      ) : (
        <TryFrame key={owner} subject={subject} href={href} />
      )}
    </section>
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
    <div className="m-auto flex max-w-[400px] flex-col items-center gap-4 p-6 text-center">
      {subject.mark}
      <div className="flex flex-col gap-1">
        <h2 className="type-section-page">Try {subject.name}</h2>
        <p className="type-row text-aomi-muted font-normal text-balance">
          {subject.intro}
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
    return <LoadingRows label="Loading your Library" rows={3} className="p-6" />;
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
      hideWallet: false,
      routing: subject.tag ? {} : { defaultAgent: subject.agent },
    }),
    [subject.agent, subject.tag],
  );
  const target = useMemo(
    () => (subject.tag ? undefined : { agent: subject.agent }),
    [subject.agent, subject.tag],
  );
  return (
    <>
      <header className="border-aomi-border flex h-12 shrink-0 items-center justify-between gap-3 border-b pr-2 pl-4">
        <Dim>Uses your own Aomi credits</Dim>
        <div className="flex items-center gap-1">
          <AomiButton
            size="sm"
            variant="ghost"
            onClick={() => setChat((last) => last + 1)}
          >
            <PencilSimpleLineIcon />
            New chat
          </AomiButton>
          <a
            href={href}
            target="_blank"
            rel="noreferrer"
            className={aomiButton({ size: "sm", variant: "ghost" })}
          >
            <ArrowSquareOutIcon />
            Open in Chat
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
    </>
  );
}

/** Tags the package in a new chat's message box, once. */
function TagPackage({ id }: { id: string }) {
  const frame = useAomiDisplayCache()?.client;
  const tagged = useRef(false);
  useEffect(() => {
    if (!frame || tagged.current) return;
    tagged.current = true;
    requestCapabilityMention({ kind: "package", id }, frame);
  }, [frame, id]);
  return null;
}
