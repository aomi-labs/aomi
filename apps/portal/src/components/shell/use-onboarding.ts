import { Aomi } from "@aomi-labs/client";
import { useEffect, useMemo, useRef, useState } from "react";
import { trackOnboarding } from "@aomi-labs/app-kit/analytics";

type Suggestion = {
  label: string;
  prompt: string;
  candidateActions?: readonly { intent: string; action: string }[];
  topic?: string;
  context?: string;
  source?: string;
  url?: string;
};
type Opening = {
  headline?: string;
  suggestions: Suggestion[];
  expiresAt: string;
};
const empty: Suggestion[] = [];
/** The first visitor of a batch waits while its ideas are researched. */
const RESEARCH_MS = 260_000;
const RETRY_MS = 20_000;
/** Together longer than the 288 seconds a failed batch holds the next one off. */
const RETRIES = 15;
const onAdvance = () => trackOnboarding("advance");
const onSuggestion = () => trackOnboarding("suggestion");

export function usePortalOnboarding(enabled: boolean, signedIn: boolean) {
  const viewed = useRef(false);
  const [opening, setOpening] = useState<Opening>();
  const [revision, reload] = useState(0);
  const failures = useRef(0);
  const [resting, rest] = useState(false);
  useEffect(() => {
    if (enabled && !viewed.current) {
      viewed.current = true;
      trackOnboarding("viewed");
    } else if (signedIn && viewed.current) {
      viewed.current = false;
      trackOnboarding("signed_in");
    }
  }, [enabled, signedIn]);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    let live = true;
    let next: number | undefined;
    const timeout = window.setTimeout(() => controller.abort(), RESEARCH_MS);
    const client = new Aomi({ baseUrl: location.origin, guest: false });
    void client.raw
      .getPublicCatalog<Opening>("onboarding", { signal: controller.signal })
      .then((data) => {
        const ttl = Date.parse(data.expiresAt) - Date.now();
        if (
          !(ttl > 0) ||
          (data.headline !== undefined && typeof data.headline !== "string") ||
          !Array.isArray(data.suggestions) ||
          !data.suggestions.length ||
          !data.suggestions.every(
            (s) =>
              typeof s?.label === "string" &&
              typeof s.prompt === "string" &&
              [s.topic, s.context, s.source, s.url].every(
                (field) => field === undefined || typeof field === "string",
              ) &&
              (!s.url || /^https:\/\//.test(s.url)),
          )
        )
          throw new Error();
        if (!live) return;
        failures.current = 0;
        setOpening(data);
        next = window.setTimeout(() => reload((n) => n + 1), ttl);
      })
      .catch(() => {
        if (!live) return;
        if (failures.current++ === 0) trackOnboarding("unavailable");
        if (failures.current <= RETRIES)
          next = window.setTimeout(() => reload((n) => n + 1), RETRY_MS);
        else rest(true);
      })
      .finally(() => window.clearTimeout(timeout));
    return () => {
      live = false;
      controller.abort();
      window.clearTimeout(timeout);
      window.clearTimeout(next);
      setOpening(undefined);
    };
  }, [enabled, revision]);
  return useMemo(
    () =>
      enabled
        ? {
            headline: opening?.headline,
            suggestions: opening?.suggestions.slice(0, 3) ?? empty,
            loading: !opening && !resting,
            refresh: () => {
              trackOnboarding("refresh");
              failures.current = 0;
              rest(false);
              const items = opening?.suggestions;
              if (opening && items && items.length > 3)
                setOpening({
                  ...opening,
                  suggestions: [...items.slice(3), ...items.slice(0, 3)],
                });
              else reload((n) => n + 1);
            },
            onAdvance,
            onSuggestion,
            onInvite: trackOnboarding,
          }
        : undefined,
    [enabled, opening, resting],
  );
}
