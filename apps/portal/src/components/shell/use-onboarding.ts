import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { trackOnboarding } from "@aomi-labs/app-kit/analytics";

type Suggestion = {
  label: string;
  prompt: string;
  askView?: true;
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
/** Always on the dial. The agent answers each one live and picks its own
 * picture and action, so a question must not claim news that can go stale.
 * Neighbours ask for different kinds of answers, so turning stays varied. */
export const QUESTIONS: Suggestion[] = [
  {
    label: "Is the crowd right about Bitcoin?",
    prompt: "Is everyone shorting BTC, and are they right?",
  },
  {
    label: "Your first $100 in crypto",
    prompt: "I have $100. Where should I start?",
  },
  {
    label: "Idle dollars could be earning",
    prompt: "Where should 5,000 USDT earn?",
  },
  {
    label: "How safe is your ETH loan?",
    prompt: "Is my ETH loan at risk of liquidation?",
  },
  {
    label: "Is Chainlink just getting started?",
    prompt: "Does LINK still have room to run?",
  },
  {
    label: "Bold or careful?",
    prompt: "What kind of investor am I?",
  },
  {
    label: "Is the Hyperliquid crowd too sure?",
    prompt: "Is everyone too bullish on HYPE?",
  },
  {
    label: "What will the Fed do next?",
    prompt: "Will the Fed cut rates at its next meeting?",
  },
  {
    label: "High yields, real or not?",
    prompt: "Which stablecoin yields above 8% are real?",
  },
  {
    label: "Is Dogecoin a bargain yet?",
    prompt: "Has DOGE fallen too far?",
  },
  {
    label: "A friend’s hot tip",
    prompt: "My friend says a new memecoin will 10x. How do I check it?",
  },
  {
    label: "Is gold still shining?",
    prompt: "Is gold near its high?",
  },
  {
    label: "So many coins, one first pick",
    prompt: "What should I buy first?",
  },
  {
    label: "Who is betting against Solana?",
    prompt: "Are traders betting against SOL?",
  },
  {
    label: "Keep your ETH and earn on it",
    prompt: "Can I earn on my ETH without selling it?",
  },
  {
    label: "Is a digital dollar always a dollar?",
    prompt: "Is USDe holding its dollar peg?",
  },
  {
    label: "Are Bitcoin funds still buying?",
    prompt: "Is money flowing into Bitcoin ETFs this week?",
  },
  {
    label: "Bitcoin, up or down?",
    prompt: "Should I bet on BTC going up or down?",
  },
  {
    label: "Is Ethereum cheap to use today?",
    prompt: "Are Ethereum fees low right now?",
  },
  {
    label: "How low can Solana go?",
    prompt: "Is SOL near its low?",
  },
];
/** A story first, then a question after each story. */
const withQuestions = (stories: Suggestion[]) =>
  Array.from({ length: Math.max(stories.length, QUESTIONS.length) }, (_, i) => [
    ...stories.slice(i, i + 1),
    ...QUESTIONS.slice(i, i + 1),
  ]).flat();
/** The first visitor of a batch waits while its ideas are researched. */
const RESEARCH_MS = 260_000;
const RETRY_MS = 20_000;
/** Together longer than the 288 seconds a failed batch holds the next one off. */
const RETRIES = 15;
/** Failures this early stay quiet: the next try may bring the stories. Trying
 * goes on after the page has said so. */
const NOTICE_MS = 15_000;
const onSuggestion = () => trackOnboarding("suggestion");

const ttl = ({ expiresAt }: Opening) => Date.parse(expiresAt) - Date.now();

function isOpening(data: Opening) {
  return (
    ttl(data) > 0 &&
    (data.headline === undefined || typeof data.headline === "string") &&
    Array.isArray(data.suggestions) &&
    data.suggestions.length > 0 &&
    data.suggestions.every(
      (s) =>
        typeof s?.label === "string" &&
        typeof s.prompt === "string" &&
        [s.topic, s.context, s.source, s.url].every(
          (field) => field === undefined || typeof field === "string",
        ) &&
        (!s.url || /^https:\/\//.test(s.url)),
    )
  );
}

/** Edge answers on the Portal's own origin, so its headers are readable. */
async function getOpening(allowStale: boolean, signal: AbortSignal) {
  const response = await fetch(
    `${location.origin}/api/onboarding${allowStale ? "?allowStale=1" : ""}`,
    { credentials: "omit", headers: { accept: "application/json" }, signal },
  );
  // Another visitor's research is still running. Nothing has failed.
  if (response.status === 503 && response.headers.get("X-Aomi-Pending") === "1")
    return "pending";
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const data = (await response.json()) as Opening;
  if (!isOpening(data)) throw new Error("Unusable opening");
  return { data, stale: response.headers.get("X-Aomi-Stale") === "1" };
}

export function usePortalOnboarding(
  enabled: boolean,
  signedIn: boolean,
  notice?: ReactNode,
) {
  const viewed = useRef(false);
  const [opening, setOpening] = useState<Opening>();
  const [failed, setFailed] = useState(false);
  const [late, setLate] = useState(false);
  const [asked, ask] = useState(0);
  const batches = useRef<{ refresh: () => void; swap: () => boolean }>(null);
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
    let live = true;
    let shown: Opening | undefined;
    /** A newer batch, kept back while the visitor looks at the shown one. */
    let held: Opening | undefined;
    let stale = false;
    /** The visitor asked for a newer batch, so it shows when it arrives. */
    let wanted = false;
    let request: AbortController | undefined;
    let failures = 0;
    let reported = false;
    let end: number | undefined;
    let retry: number | undefined;

    function show(batch?: Opening, old = false) {
      shown = batch;
      stale = old;
      held = undefined;
      wanted = false;
      window.clearTimeout(end);
      if (batch)
        end = window.setTimeout(() => {
          if (swap()) return;
          show();
          void load();
        }, ttl(batch));
      setOpening(batch);
    }
    function swap() {
      if (!held || ttl(held) <= 0) return false;
      show(held);
      return true;
    }
    async function load(allowStale = false) {
      // A batch being researched takes minutes. Don't start it over.
      if (request) return;
      window.clearTimeout(retry);
      const controller = (request = new AbortController());
      const timeout = window.setTimeout(() => controller.abort(), RESEARCH_MS);
      const answer = await getOpening(allowStale, controller.signal).catch(
        () => undefined,
      );
      window.clearTimeout(timeout);
      if (!live) return;
      request = undefined;
      if (typeof answer === "object") {
        failures = 0;
        reported = false;
        if (shown && !wanted) {
          held = answer.data;
          return;
        }
        show(answer.data, answer.stale);
        if (answer.stale) void load();
        return;
      }
      if (shown && !wanted) return;
      if (!shown) {
        setFailed(answer !== "pending");
        if (answer !== "pending" && !reported) {
          reported = true;
          trackOnboarding("unavailable");
        }
      }
      if (failures++ < RETRIES)
        retry = window.setTimeout(() => void load(), RETRY_MS);
    }

    batches.current = {
      swap,
      refresh() {
        failures = 0;
        reported = false;
        if (swap()) return;
        const items = shown?.suggestions;
        if (shown && items && items.length > 3) {
          shown = {
            ...shown,
            suggestions: [...items.slice(3), ...items.slice(0, 3)],
          };
          setOpening(shown);
          if (!stale) return;
        }
        // Old stories stay until newer ones are here.
        if (stale) wanted = true;
        else show();
        ask((n) => n + 1);
        void load();
      },
    };
    void load(true);
    return () => {
      live = false;
      batches.current = null;
      request?.abort();
      window.clearTimeout(end);
      window.clearTimeout(retry);
      setOpening(undefined);
    };
  }, [enabled]);
  const waiting = enabled && !opening;
  useEffect(() => {
    if (!waiting) return;
    const notice = window.setTimeout(() => setLate(true), NOTICE_MS);
    return () => {
      window.clearTimeout(notice);
      setLate(false);
      setFailed(false);
    };
  }, [waiting, asked]);
  // The visitor has just left the home page, so its stories can change unseen.
  const onAdvance = useCallback(() => {
    trackOnboarding("advance");
    batches.current?.swap();
  }, []);
  const suggestions = useMemo(
    () => withQuestions(opening?.suggestions ?? []),
    [opening],
  );
  return useMemo(
    () =>
      enabled
        ? {
            headline: opening?.headline,
            suggestions,
            loading: !opening && !(late && failed),
            failed: !opening && late && failed,
            slow: late,
            notice,
            refresh: () => {
              trackOnboarding("refresh");
              batches.current?.refresh();
            },
            onAdvance,
            onSuggestion,
            onInvite: trackOnboarding,
          }
        : undefined,
    [enabled, opening, suggestions, late, failed, notice, onAdvance],
  );
}
