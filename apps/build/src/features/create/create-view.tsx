import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AomiFrame } from "@aomi-labs/widget/frame";
import {
  AomiWalletKitProvider,
  useAomiWalletKit,
  requestWalletPickerOpen,
  aomiButton,
} from "@aomi-labs/widget/host-composition";
import { useGitHubSession } from "@/components/control-plane/github-session-context";
import { fetchReleases, publishBundle } from "@/features/packages/client";
import { usePublisher } from "@/features/packages/hooks";
import { readHistory, saveHistory } from "./thread-history";
import { builder, CreateThreadObserver } from "./thread-observer";
import {
  deleteDraft,
  listDrafts,
  checkedBundle,
  type PackageDraft,
} from "./drafts";
import { useConfirmDialog } from "@aomi-labs/widget/controls";

export function CreateView() {
  return (
    <AomiWalletKitProvider
      preset="wallets-only"
      agent={builder.agent}
      account={{
        mode: "aomi-backend",
        baseUrl: "/",
        ...(typeof window !== "undefined"
          ? {
              authDomain: window.location.host,
              authUri: window.location.origin,
            }
          : {}),
      }}
    >
      <CreateSession />
    </AomiWalletKitProvider>
  );
}
function CreateSession() {
  const wallet = useAomiWalletKit();
  const { account } = useGitHubSession();
  return (
    <CreateWorkspace
      key={JSON.stringify([wallet.accountUser?.id, account.githubLogin])}
    />
  );
}
function CreateWorkspace() {
  const wallet = useAomiWalletKit();
  const owner = wallet.accountUser?.id;
  const signedIn = Boolean(owner && !wallet.accountGuest);
  const [confirmed, setConfirmed] = useState(false);
  const [all, setAll] = useState(false);
  const { account } = useGitHubSession();
  const publisher = usePublisher(account.signedIn);
  const [history, setHistory] = useState(() =>
    readHistory(wallet.accountUser?.id),
  );
  const [frameEpoch, setFrameEpoch] = useState(0);
  const [selection, select] = useState<{ id?: string; title?: string }>({
    id: history.active,
  });
  const thread = selection.id;
  function selectThread(id?: string, title?: string) {
    select({ id, title });
    if (!id) setHistory((previous) => saveHistory(owner, previous));
  }
  const query = useQueryClient();
  const current = useQuery({
    queryKey: ["package-drafts", account.githubLogin, owner, "thread", thread],
    enabled: !!thread && signedIn && confirmed,
    retry: false,
    queryFn: ({ signal }) => listDrafts(thread, signal, owner),
  });
  const accountDrafts = useQuery({
    queryKey: ["package-drafts", account.githubLogin, owner, null],
    enabled: all && signedIn && confirmed,
    retry: false,
    queryFn: ({ signal }) => listDrafts(undefined, signal, owner),
  });
  const drafts = all ? accountDrafts : current;
  // A successful thread-scoped response proves the server bound this
  // conversation to the signed-in author and the private authoring domain.
  useEffect(() => {
    if (
      signedIn &&
      confirmed &&
      thread &&
      current.isSuccess &&
      !current.isFetching
    ) {
      setHistory((previous) =>
        saveHistory(owner, previous, thread, selection.title),
      );
    }
  }, [
    thread,
    signedIn,
    confirmed,
    current.isSuccess,
    current.isFetching,
    owner,
    selection.title,
  ]);
  if (signedIn && !confirmed)
    return (
      <section className="space-y-4">
        <h1 className="type-section-page">Create with AI</h1>
        <p>
          AI usage is charged to Aomi account <strong>{owner}</strong>. GitHub{" "}
          <strong>@{account.githubLogin}</strong> authorizes publishing.
        </p>
        <button
          className={aomiButton({ size: "sm" })}
          onClick={() => setConfirmed(true)}
        >
          Open private workspace
        </button>{" "}
        <button
          className="underline"
          onClick={() => void wallet.signOutAccount?.()}
        >
          Sign out of Aomi
        </button>
      </section>
    );
  return (
    <div className="grid min-h-[70vh] gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(18rem,24rem)]">
      <section className="min-w-0">
        <h1 className="type-section-page mb-2">Create with AI</h1>
        <p className="text-aomi-muted mb-4">
          Describe a skill or pure computation tool. Review its source and
          checks before publishing.
        </p>
        {!signedIn && (
          <div className="mb-4 space-y-2">
            <p>
              Connect a wallet already linked to your Aomi account to use its
              balance. A new wallet creates a separate Aomi account. GitHub
              authorizes publishing separately.
            </p>
            <button
              className={aomiButton({ size: "sm" })}
              onClick={requestWalletPickerOpen}
            >
              Sign in to Aomi
            </button>
          </div>
        )}
        <p className="text-aomi-muted type-row mb-3">
          AI usage is charged to your Aomi account.{" "}
          <a className="underline" href="https://aomi.chat/?settings=usage">
            Open Chat to manage your balance and billing
          </a>
          .
        </p>
        {signedIn && (
          <div className="mb-3 flex flex-wrap items-center gap-3">
            <label>
              Saved conversations{" "}
              <select
                aria-label="Saved conversations"
                value={thread ?? ""}
                onChange={(e) => {
                  setAll(false);
                  selectThread(e.target.value || undefined);
                  if (!e.target.value) setFrameEpoch((n) => n + 1);
                }}
              >
                <option value="">New conversation</option>
                {history.threads.map((id) => (
                  <option key={id} value={id}>
                    {history.titles?.[id] ??
                      `Conversation ${history.threads.length - history.threads.indexOf(id)}`}
                  </option>
                ))}
              </select>
            </label>
            <button
              onClick={() => {
                setAll(false);
                selectThread();
                setFrameEpoch((n) => n + 1);
              }}
            >
              New conversation
            </button>
          </div>
        )}
        <AomiFrame.Root
          key={`${wallet.accountUser?.id ?? "signed-out"}:${frameEpoch}`}
          backendUrl="/"
          agent={builder.agent}
          agentTarget={builder}
          accountSessionAvailable={signedIn}
          persistThread={false}
          threadId={thread}
          initialThreadId={thread}
          showSidebar={false}
          height="65vh"
          walletPosition={null}
        >
          <CreateThreadObserver
            onMaterialized={(id, title) => {
              selectThread(id, title);
              void query.invalidateQueries({ queryKey: ["package-drafts"] });
            }}
          />
          <AomiFrame.Composer sendDisabled={!signedIn} />
        </AomiFrame.Root>
      </section>
      <aside aria-label="Draft review" className="min-w-0 space-y-4">
        <h2 className="type-section">Draft review</h2>
        {signedIn && (
          <>
            <p className="type-meta">
              Aomi {owner} · GitHub @{account.githubLogin}
            </p>
            <button className="underline" onClick={() => setAll(!all)}>
              {all ? "Current conversation" : "All my drafts"}
            </button>{" "}
            <button
              className="underline"
              onClick={() => void wallet.signOutAccount?.()}
            >
              Sign out of Aomi
            </button>
          </>
        )}
        {publisher.isError && (
          <div role="alert">
            <p>
              Could not load your GitHub publisher. Publishing is unavailable
              until it loads.
            </p>
            <button
              className="underline"
              onClick={() => void publisher.refetch()}
            >
              Retry publisher
            </button>
          </div>
        )}
        {publisher.isPending && (
          <p role="status">Loading your GitHub publisher…</p>
        )}
        {drafts.error && <p role="alert">{drafts.error.message}</p>}
        {!drafts.data?.length && (
          <p>Drafts and check results appear here as you build.</p>
        )}
        {signedIn &&
          drafts.data?.map((draft) => (
            <SavedDraft
              key={JSON.stringify([
                draft.id,
                draft.revision,
                publisher.data?.publisher,
              ])}
              onResume={
                all && draft.thread_id && draft.thread_id !== thread
                  ? () => {
                      setAll(false);
                      selectThread(draft.thread_id);
                      setFrameEpoch((n) => n + 1);
                    }
                  : undefined
              }
              owner={owner!}
              onDeleted={() =>
                void query.invalidateQueries({ queryKey: ["package-drafts"] })
              }
              draft={draft}
              publisher={publisher.data?.publisher}
              onPublished={() => {
                void query.invalidateQueries({ queryKey: ["build"] });
              }}
            />
          ))}
      </aside>
    </div>
  );
}
function SavedDraft(props: React.ComponentProps<typeof DraftReview>) {
  const { draft, publisher } = props;
  const digest = draft.check_result?.digest;
  const releases = useQuery({
    queryKey: ["build", "draft-releases", publisher, draft.draft.name],
    enabled: !!publisher && !!digest,
    retry: false,
    queryFn: () => fetchReleases("package", `${publisher}/${draft.draft.name}`),
  });
  const match = releases.data?.releases.find((r) => r.digest === digest);
  return <DraftReview {...props} published={match?.number} />;
}

export function DraftReview({
  draft,
  publisher,
  onPublished,
  owner,
  onDeleted,
  onResume,
  published,
}: {
  owner: string;
  onDeleted?: () => void;
  onResume?: () => void;
  published?: number;
  draft: PackageDraft;
  publisher?: string;
  onPublished: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [submitted, setRelease] = useState<number>();
  const release = published ?? submitted;
  const pending = useRef<AbortController | null>(null);
  useEffect(
    () => () => pending.current?.abort(),
    [owner, publisher, draft.id, draft.revision, draft.check_result?.digest],
  );
  const { confirm, dialog } = useConfirmDialog();
  async function remove() {
    if (
      !owner ||
      busy ||
      !(await confirm({
        title: "Delete this draft?",
        description:
          "Its saved revisions go too. Published releases and chat messages will remain.",
        confirmLabel: "Delete draft",
        tone: "danger",
      }))
    )
      return;
    setBusy(true);
    try {
      await deleteDraft(draft, owner);
      onDeleted?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Delete failed.");
    } finally {
      setBusy(false);
    }
  }
  const unchecked =
    !draft.check_result || draft.check_result.status === "unchecked";
  async function publish() {
    if (!publisher || busy || pending.current || release !== undefined) return;
    const attempt = new AbortController();
    pending.current = attempt;
    setBusy(true);
    setError("");
    try {
      const bundle = await checkedBundle(draft, owner);
      attempt.signal.throwIfAborted();
      const current = await listDrafts(draft.thread_id, attempt.signal, owner);
      if (
        !current.some(
          (d) =>
            d.id === draft.id &&
            d.revision === draft.revision &&
            d.check_result?.status === "passed" &&
            d.check_result.digest === draft.check_result?.digest,
        )
      ) {
        throw Error(
          "Draft changed. Review the latest revision before publishing.",
        );
      }
      attempt.signal.throwIfAborted();
      const result = await publishBundle(
        `${publisher}/${draft.draft.name}`,
        bundle,
      );
      if (result.release.digest !== draft.check_result?.digest)
        throw Error("Release digest does not match the reviewed revision.");
      setRelease(result.release.number);
      onPublished();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Publish failed.");
    } finally {
      pending.current = null;
      setBusy(false);
    }
  }
  return (
    <article className="rounded-control border-aomi-border space-y-3 border p-4">
      <h3>
        {publisher ? `${publisher}/` : ""}
        {draft.draft.name} · revision {draft.revision}
      </h3>
      <p>{draft.draft.description}</p>
      <details>
        <summary>Review source and fixture</summary>
        <pre className="type-row max-h-96 overflow-auto break-all whitespace-pre-wrap">
          {JSON.stringify(draft.draft, null, 2)}
        </pre>
      </details>
      <p role="status">
        Checks: {unchecked ? "not checked" : draft.check_result?.status}
        {draft.check_result?.tests !== undefined
          ? ` · ${draft.check_result.tests} tests`
          : ""}
      </p>
      {unchecked && (
        <p>Ask the builder to check this revision before publishing.</p>
      )}
      {draft.check_result?.error && (
        <pre className="break-all whitespace-pre-wrap">
          {draft.check_result.error}
        </pre>
      )}
      {draft.check_result?.digest && (
        <p className="type-meta break-all">
          Digest: {draft.check_result.digest}
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      {release !== undefined ? (
        <p role="status">
          Published release #{release}.{" "}
          <a className="underline" href="/releases">
            Review and promote in Releases
          </a>
          .
        </p>
      ) : (
        <button
          className={aomiButton({ size: "sm" })}
          disabled={
            !publisher ||
            busy ||
            draft.check_result?.status !== "passed" ||
            !draft.check_result.digest
          }
          onClick={publish}
        >
          {busy
            ? "Publishing…"
            : `Publish ${publisher ?? "…"}/${draft.draft.name} revision ${draft.revision}`}
        </button>
      )}
      <p className="text-aomi-muted type-meta">
        Publishing creates a release. Promotion is a separate step.
      </p>
      {onResume && (
        <button className="mr-3 underline" disabled={busy} onClick={onResume}>
          Open conversation
        </button>
      )}
      {onDeleted && (
        <button className="underline" disabled={busy} onClick={remove}>
          Delete draft
        </button>
      )}
      {dialog}
    </article>
  );
}
