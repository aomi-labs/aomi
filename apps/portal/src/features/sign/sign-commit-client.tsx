import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { CommitNotFoundError, type CommitHandle } from "@aomi-labs/client";
import {
  AomiSheet,
  CommitSignPanel,
  LoadingPane,
  preloadCommitSignPanel,
  SheetHeader,
} from "@aomi-labs/widget/host-composition";
import { createPortalAomi } from "@/lib/portal-client";
import { StandalonePage } from "@/components/shell/standalone-page";

type LoadState =
  | { kind: "loading" }
  | { kind: "ready"; handle: CommitHandle }
  | { kind: "failed"; title: string; detail?: string };

const home = () => window.location.assign("/");

/** `/sign/:ref`: the wallet picker if needed, then the commit's review sheet. */
export function SignCommitClient({ commitRef }: { commitRef: string }) {
  // The commit read and the review's code start with the account read, not
  // after it. A layout effect, so it runs before Review's first effect.
  const early = useRef<Promise<CommitHandle>>(undefined);
  useLayoutEffect(() => {
    preloadCommitSignPanel();
    const opening = createPortalAomi().commits.get(commitRef);
    opening.catch(() => undefined);
    early.current = opening;
    return () => {
      if (early.current === opening)
        void opening.then(
          (handle) => handle.close(),
          () => undefined,
        );
      early.current = undefined;
    };
  }, [commitRef]);
  const open = useCallback(() => {
    const read = () => createPortalAomi().commits.get(commitRef);
    const opening = early.current;
    early.current = undefined;
    // A read sent before the session was known may have failed: read again.
    return opening ? opening.catch(read) : read();
  }, [commitRef]);
  return (
    <StandalonePage purpose={{ text: "To review a trade" }}>
      <Review open={open} />
    </StandalonePage>
  );
}

function Review({ open }: { open: () => Promise<CommitHandle> }) {
  const [state, setState] = useState<LoadState>({ kind: "loading" });

  useEffect(() => {
    let cancelled = false;
    let opened: CommitHandle | undefined;
    setState({ kind: "loading" });
    open().then(
      (handle) => {
        if (cancelled) return handle.close();
        opened = handle;
        setState({ kind: "ready", handle });
      },
      (error: unknown) => {
        if (cancelled) return;
        setState(
          error instanceof CommitNotFoundError
            ? {
                kind: "failed",
                title: "This request doesn’t exist",
                detail: "It may belong to another account.",
              }
            : {
                kind: "failed",
                title: "This request couldn’t be loaded",
                detail:
                  error instanceof Error ? error.message : "Try again later.",
              },
        );
      },
    );
    return () => {
      cancelled = true;
      opened?.close();
    };
  }, [open]);

  if (state.kind === "loading")
    return (
      <LoadingPane
        label="Loading the transaction"
        className="absolute inset-0"
      />
    );
  if (state.kind === "ready")
    return <CommitSignPanel handle={state.handle} onClose={home} />;
  return (
    <AomiSheet backdrop={false}>
      <SheetHeader
        title={state.title}
        description={state.detail}
        onClose={home}
      />
    </AomiSheet>
  );
}
