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
type Question = Suggestion & {
  /** What the answer looks at. It never goes stale, and stands under the
   * question until there is a figure. A topic is shown, never sent. */
  topic: string;
  /** The id of its live figure (`opening-figures.ts` in the edge Worker). */
  figure?: string;
};
/** Live figures for the fixed questions, by id. */
type Figures = Record<
  string,
  { context: string; source: string; validUntil: string }
>;
/** Always on the dial. The agent answers each one live and picks its own
 * picture and action, so a question must not claim news that can go stale.
 * Neighbours ask for different kinds of answers, so turning stays varied. */
export const QUESTIONS: Question[] = [
  {
    label: "Is the crowd right about Bitcoin?",
    prompt: "Is everyone shorting BTC, and are they right?",
    topic: "Funding and open interest",
    figure: "btc-bets",
  },
  {
    label: "Your first $100 in crypto",
    prompt: "I have $100. Where should I start?",
    topic: "Coins, risk and first steps",
    figure: "btc-100",
  },
  {
    label: "Idle dollars could be earning",
    prompt: "Where should 5,000 USDT earn?",
    topic: "Lending rates, side by side",
    figure: "usdt-rate",
  },
  {
    label: "How safe is your ETH loan?",
    prompt: "Is my ETH loan at risk of liquidation?",
    topic: "Collateral, debt and ETH’s price",
    figure: "eth-day",
  },
  {
    label: "Is Chainlink just getting started?",
    prompt: "Does LINK still have room to run?",
    topic: "Price history and demand",
    figure: "link-month",
  },
  {
    label: "Bold or careful?",
    prompt: "What kind of investor am I?",
    topic: "Your goals, time and nerves",
    figure: "btc-gold-day",
  },
  {
    label: "Is the Hyperliquid crowd too sure?",
    prompt: "Is everyone too bullish on HYPE?",
    topic: "Longs, shorts and funding",
    figure: "hype-bets",
  },
  {
    label: "What will the Fed do next?",
    prompt: "Will the Fed cut rates at its next meeting?",
    topic: "Odds before each meeting",
    figure: "fed",
  },
  {
    label: "High yields, real or not?",
    prompt: "Which stablecoin yields above 8% are real?",
    topic: "Where each yield comes from",
    figure: "high-yields",
  },
  {
    label: "Is Dogecoin a bargain yet?",
    prompt: "Has DOGE fallen too far?",
    topic: "The price against its peak",
    figure: "doge-year",
  },
  {
    label: "A friend’s hot tip",
    prompt: "My friend says a new memecoin will 10x. How do I check it?",
    topic: "Contract, liquidity, top holders",
  },
  {
    label: "Is gold still shining?",
    prompt: "Is gold near its high?",
    topic: "The gold price and its high",
    figure: "gold",
  },
  {
    label: "So many coins, one first pick",
    prompt: "What should I buy first?",
    topic: "Size, risk and track record",
    figure: "btc-eth-year",
  },
  {
    label: "Who is betting against Solana?",
    prompt: "Are traders betting against SOL?",
    topic: "Short bets and what they cost",
    figure: "sol-bets",
  },
  {
    label: "Keep your ETH and earn on it",
    prompt: "Can I earn on my ETH without selling it?",
    topic: "Staking and lending, compared",
    figure: "staked-eth",
  },
  {
    label: "Is a digital dollar always a dollar?",
    prompt: "Is USDe holding its dollar peg?",
    topic: "The price against one dollar",
    figure: "usde",
  },
  {
    label: "Are Bitcoin funds still buying?",
    prompt: "Is money flowing into Bitcoin ETFs this week?",
    topic: "Fund news and Bitcoin’s price",
    figure: "btc-month",
  },
  {
    label: "Bitcoin, up or down?",
    prompt: "Should I bet on BTC going up or down?",
    topic: "The case for each side",
    figure: "btc-week",
  },
  {
    label: "Is Ethereum cheap to use today?",
    prompt: "Are Ethereum fees low right now?",
    topic: "Network fees in dollars",
    figure: "eth-transfer",
  },
  {
    label: "How low can Solana go?",
    prompt: "Is SOL near its low?",
    topic: "The price against its low",
    figure: "sol-year",
  },
];
/** The fixed questions, each with its live figure where there is one. */
const questionsWith = (figures: Figures): Suggestion[] =>
  QUESTIONS.map((question) => {
    const figure = question.figure && figures[question.figure];
    return figure
      ? { ...question, topic: figure.context, source: figure.source }
      : question;
  });
/** A story first, then a question after each story. */
const withQuestions = (stories: Suggestion[], questions: Suggestion[]) =>
  Array.from({ length: Math.max(stories.length, questions.length) }, (_, i) => [
    ...stories.slice(i, i + 1),
    ...questions.slice(i, i + 1),
  ]).flat();
/** A failure this early stays quiet: one more try may bring the stories. */
const NOTICE_MS = 15_000;
const RETRY_MS = 10_000;
const onSuggestion = () => trackOnboarding("suggestion");
const trackInvite = (
  event: "offered" | "dismissed" | "started" | "exhausted",
) => trackOnboarding(event);
const onAgentSetup = (
  event: "opened" | "app" | "route" | "action",
  choice: { agent: string; route: "mcp" | "skill" },
) => trackOnboarding(`agent_${event}`, choice);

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

const endOf = ({ validUntil }: Figures[string]) => Date.parse(validUntil);

/** The figures that can be shown now. */
const current = (figures: unknown): Figures =>
  Object.fromEntries(
    Object.entries((figures ?? {}) as Figures).filter(
      ([, figure]) =>
        typeof figure?.context === "string" &&
        typeof figure.source === "string" &&
        endOf(figure) > Date.now(),
    ),
  );

/** What Edge has stored: figures, and the stories when it has any that hold.
 * Reading them starts no research. */
async function getOpening() {
  const response = await fetch(`${location.origin}/api/onboarding`, {
    credentials: "omit",
    headers: { accept: "application/json" },
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const data = (await response.json()) as Opening & { figures?: unknown };
  return {
    batch: isOpening(data) ? data : undefined,
    figures: current(data.figures),
  };
}

export function usePortalOnboarding(
  enabled: boolean,
  signedIn: boolean,
  notice?: ReactNode,
) {
  const viewed = useRef(false);
  const [opening, setOpening] = useState<Opening>();
  const [figures, setFigures] = useState<Figures>({});
  const [failed, setFailed] = useState(false);
  const [late, setLate] = useState(false);
  const [asked, ask] = useState(0);
  const batches = useRef<{ refresh: () => void }>(null);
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
    let timer: number | undefined;

    function show(batch?: Opening) {
      shown = batch;
      window.clearTimeout(timer);
      if (batch) timer = window.setTimeout(renew, ttl(batch));
      setOpening(batch);
    }
    function renew() {
      show();
      void load();
    }
    async function load(retry = true) {
      const answer = await getOpening().catch(() => undefined);
      if (!live || shown) return;
      if (answer) setFigures(answer.figures);
      const batch = answer?.batch;
      setFailed(!batch);
      if (batch) return show(batch);
      if (!retry) return;
      trackOnboarding("unavailable");
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void load(false), RETRY_MS);
    }

    batches.current = {
      refresh() {
        const items = shown?.suggestions;
        if (shown && items && items.length > 3)
          return show({
            ...shown,
            suggestions: [...items.slice(3), ...items.slice(0, 3)],
          });
        ask((n) => n + 1);
        renew();
      },
    };
    void load();
    return () => {
      live = false;
      batches.current = null;
      window.clearTimeout(timer);
      setOpening(undefined);
    };
  }, [enabled]);
  // A page left open drops each figure when it is too old to be current.
  useEffect(() => {
    const ends = Object.values(figures).map(endOf);
    if (!ends.length) return;
    const timer = window.setTimeout(
      () => setFigures(current),
      Math.min(...ends) - Date.now(),
    );
    return () => window.clearTimeout(timer);
  }, [figures]);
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
  const onAdvance = useCallback(() => {
    trackOnboarding("advance");
  }, []);
  const suggestions = useMemo(
    () => withQuestions(opening?.suggestions ?? [], questionsWith(figures)),
    [opening, figures],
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
            onInvite: trackInvite,
            onAgentSetup,
          }
        : undefined,
    [enabled, opening, suggestions, late, failed, notice, onAdvance],
  );
}
