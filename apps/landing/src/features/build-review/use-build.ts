import { useEffect, useState } from "react";
import {
  MAX_WAIT_MS,
  ReviewError,
  type BuildPreview,
  type BuildsApi,
} from "./build-review-api";

/** States that can still change, so the page keeps long-polling. */
const LIVE = new Set(["ready", "purchased"]);

export type BuildRead = {
  build: BuildPreview | null;
  error: ReviewError | null;
};

/**
 * Read the Build at once, then long-poll with `wait_ms` while its state can
 * still change. A long-poll that returns at once without a change waits a
 * little before the next, so a server that doesn't hold the request is not
 * hammered.
 */
export function useBuild(api: BuildsApi | null): BuildRead {
  const [read, setRead] = useState<BuildRead>({ build: null, error: null });

  useEffect(() => {
    if (!api) return;
    const controller = new AbortController();
    const { signal } = controller;
    const pause = (ms: number) =>
      new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, ms);
        signal.addEventListener("abort", () => {
          clearTimeout(timer);
          resolve();
        });
      });

    void (async () => {
      let last: BuildPreview | null = null;
      let waitMs = 0;
      while (!signal.aborted) {
        const started = Date.now();
        try {
          const build = await api.read(waitMs, signal);
          if (signal.aborted) return;
          const changed =
            !last || last.state !== build.state || last.digest !== build.digest;
          last = build;
          setRead({ build, error: null });
          if (!LIVE.has(build.state)) return;
          if (!changed && Date.now() - started < 1_000) await pause(3_000);
          waitMs = MAX_WAIT_MS;
        } catch (error) {
          if (signal.aborted) return;
          const failure =
            error instanceof ReviewError
              ? error
              : new ReviewError({
                  code: "network_error",
                  reason: "Aomi couldn't be reached.",
                  fix: "Check your connection; the page retries on its own.",
                  retryable: true,
                });
          setRead((previous) => ({ build: previous.build, error: failure }));
          if (!failure.retryable) return;
          await pause(5_000);
          waitMs = 0;
        }
      }
    })();

    return () => controller.abort();
  }, [api]);

  return read;
}
