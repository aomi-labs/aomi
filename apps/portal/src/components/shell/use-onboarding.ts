import { Aomi } from "@aomi-labs/client";
import { useEffect, useMemo, useRef, useState } from "react";
import { trackOnboarding } from "@aomi-labs/app-kit/analytics";

type Suggestion = {
  label: string;
  prompt: string;
  topic?: string;
  context?: string;
  source?: string;
};
type Opening = {
  headline?: string;
  suggestions: Suggestion[];
  expiresAt: string;
};
const empty: Suggestion[] = [];
const onAdvance = () => trackOnboarding("advance");
const onSuggestion = () => trackOnboarding("suggestion");

export function usePortalOnboarding(enabled: boolean, signedIn: boolean) {
  const viewed = useRef(false);
  const [opening, setOpening] = useState<Opening>();
  const [revision, reload] = useState(0);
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
    let expiry: number | undefined;
    const timeout = window.setTimeout(() => controller.abort(), 15000);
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
              [s.topic, s.context, s.source].every(
                (field) => field === undefined || typeof field === "string",
              ),
          )
        )
          throw new Error();
        if (controller.signal.aborted) return;
        setOpening(data);
        expiry = window.setTimeout(() => setOpening(undefined), ttl);
      })
      .catch(() => {
        if (!controller.signal.aborted) trackOnboarding("unavailable");
      })
      .finally(() => window.clearTimeout(timeout));
    return () => {
      controller.abort();
      window.clearTimeout(timeout);
      window.clearTimeout(expiry);
      setOpening(undefined);
    };
  }, [enabled, revision]);
  return useMemo(
    () =>
      enabled
        ? {
            headline: opening?.headline,
            suggestions: opening?.suggestions.slice(0, 3) ?? empty,
            refresh: () => {
              trackOnboarding("refresh");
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
    [enabled, opening],
  );
}
