import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  type ReactNode,
} from "react";
import {
  normalizeSolanaCluster,
  parseAomiReference,
  replyFacts,
  shortAddress,
  type ReplyFact,
} from "@aomi-labs/client";
import { useMessage, useThread } from "@assistant-ui/react";
import { packageName } from "@/portfolio/model";
import { useOptionalPortfolio } from "@/portfolio/portfolio-context";
import {
  tokenChainLabel,
  tokenMark,
  useRegistryToken,
} from "@/composer/capability-composer/tokens";
import { resolveReference } from "@/composer/capability-composer/references";
import { useCapabilityCatalog } from "@/composer/capability-composer/catalog";
import { traceIcon } from "./trace-icons";
import { explorerUrl } from "./explorer-links";
import { OnchainLink } from "./onchain-link";
import type { SwapReceipt } from "./reply-flow/receipt";
import { ReceiptFlow, ReplyFlow, readFlow } from "./reply-flow";
import { ReplyChart } from "./reply-chart";

type Facts = ReadonlyMap<string, ReplyFact | undefined>;
const Reply = createContext<Facts>(new Map());
export function ReplyScope({ children }: { children: ReactNode }) {
  const selector = useMemo(() => {
    let previous = replyFacts([]);
    return ({ content }: { content: readonly unknown[] }) => {
      const next = replyFacts(content);
      if (
        next.size !== previous.size ||
        [...next].some(
          ([id, fact]) => !previous.has(id) || previous.get(id) !== fact,
        )
      )
        previous = next;
      return previous;
    };
  }, []);
  const facts = useMessage(selector);
  return <Reply.Provider value={facts}>{children}</Reply.Provider>;
}

function marked(
  name: string,
  Icon?: React.ComponentType<{ className?: string }>,
  title?: string,
) {
  return (
    <span className="font-medium [overflow-wrap:anywhere]" title={title}>
      {Icon && (
        <span
          aria-hidden="true"
          className="mr-1 inline-flex size-[1em] items-center justify-center align-[-0.14em]"
        >
          <Icon className="size-full" />
        </span>
      )}
      {name}
    </span>
  );
}

export function SwapGraphic({ sent, received }: SwapReceipt) {
  const chain = sent.chain;
  return (
    <ReceiptFlow
      sent={{ entity: "sent", amount: sent.whole, chain }}
      received={{ entity: "received", amount: received.whole, chain }}
      label={(id) => {
        if (id === chain)
          return marked(tokenChainLabel(chain), traceIcon("chain:" + chain));
        const chip = id === "sent" ? sent : received;
        return marked(
          chip.symbol,
          traceIcon(chip.icon, undefined, {
            symbol: chip.symbol,
            badge: chip.badge,
          }),
          chip.address,
        );
      }}
    />
  );
}

function RegistryLabel({
  chain,
  address,
  symbol = "",
}: {
  chain?: string;
  address?: string;
  symbol?: string;
}) {
  const row = useRegistryToken(
    symbol,
    chain && address ? { chain, address } : undefined,
  );
  const name =
    row?.symbol ||
    symbol ||
    (address === "native" ? "Native" : shortAddress(address!));
  return marked(
    name,
    tokenMark(row?.icon ?? null, name),
    chain ? tokenChainLabel(chain) + " · " + address : (row?.name ?? undefined),
  );
}

function OwnedLabel({ id }: { id: string }) {
  const portfolio = useOptionalPortfolio();
  const catalog = useCapabilityCatalog();
  const load = portfolio?.load;
  useEffect(() => {
    load?.();
  }, [load]);
  const ref = resolveReference(id, "", catalog, portfolio);
  const wallet = catalog.find(
    (item) => item.kind === "wallet" && item.walletIds?.includes(id.slice(7)),
  );
  const name = ref.label || (id.startsWith("wallet:") && wallet?.label);
  return name ? (
    marked(
      name,
      ref.Icon,
      [ref.wallet, ref.chain && tokenChainLabel(ref.chain)]
        .filter(Boolean)
        .join(" · "),
    )
  ) : (
    <span>{id}</span>
  );
}

export function ReplyLabel({ id }: { id: string }) {
  const facts = useContext(Reply);
  const portfolio = useOptionalPortfolio();
  const ref = parseAomiReference(id);
  if (!ref) return <>{id}</>;
  const fact =
    ref.kind === "out"
      ? facts.get(id)
      : Array.from(facts.values()).find((f) => f?.entity === id);
  const chip = fact?.chip;
  if (chip && (chip.kind === "token" || chip.kind === "contract")) {
    const Icon = traceIcon(chip.icon, undefined, {
      symbol: chip.label,
      badge: chip.kind === "token" ? chip.badge : undefined,
    });
    return marked(
      chip.label,
      Icon,
      tokenChainLabel(chip.chain) + " · " + chip.address,
    );
  }
  switch (ref.kind) {
    case "pnl":
      return (
        <span
          className={
            ref.value.startsWith("+")
              ? "text-aomi-success tabular-nums"
              : "text-aomi-danger tabular-nums"
          }
        >
          {ref.value.replace("USD", " USD")}
        </span>
      );
    case "package":
      return marked(
        packageName(ref.value, portfolio?.packageNames),
        traceIcon(id),
        ref.value,
      );
    case "chain":
      return marked(
        tokenChainLabel(ref.value),
        traceIcon("chain:" + ref.value),
      );
    case "asset":
      return <RegistryLabel symbol={ref.value} />;
    case "token":
      return <RegistryLabel chain={ref.chain} address={ref.address} />;
    case "holding":
    case "position":
    case "wallet":
      return <OwnedLabel id={id} />;
    case "tx":
    case "contract": {
      const network =
        normalizeSolanaCluster(ref.chain) ?? Number(ref.chain.split(":")[1]);
      const href = explorerUrl(
        network,
        ref.kind === "tx" ? "tx" : "address",
        ref.address,
      );
      return (
        <OnchainLink href={href ?? undefined}>
          {shortAddress(ref.address)}
        </OnchainLink>
      );
    }
    case "out":
      return (
        <span className="text-muted-foreground">Reference unavailable</span>
      );
  }
}

function label(id: string) {
  return <ReplyLabel id={/^(eip155|solana):/.test(id) ? "chain:" + id : id} />;
}

// The model can ask for the projection tab. Only an explicit USD
// assumption in the associated user turn or a typed source can enable it.
function ChartBlock({
  language,
  body,
  resolve,
}: {
  language: string;
  body: string;
  resolve: (id: string) => unknown;
}) {
  const messageId = useMessage((s) => s.id);
  const prompt = useThread(({ messages }) => {
    const current = messages.findIndex((m) => m.id === messageId);
    for (let i = current - 1; i >= 0; i--) {
      const m = messages[i]!;
      if (m.role === "user")
        return m.content
          .map((p) => (p.type === "text" ? p.text : ""))
          .join(" ");
    }
    return "";
  });
  const checked = language.replace(
    /\s+principal_usd=(\d+(?:\.\d+)?)\b/g,
    (option, n) => {
      const usd =
        /(?:\$\s*|\bUSD\s+)(\d+(?:,\d{3})*(?:\.\d+)?)(?![\d\w.]|,\d)|\b(\d+(?:,\d{3})*(?:\.\d+)?)\s*(?:USD|dollars?)\b/gi;
      const match = [...prompt.matchAll(usd)].some(
        (m) => Number((m[1] ?? m[2]!).replaceAll(",", "")) === Number(n),
      );
      return match ? option : "";
    },
  );
  return (
    <ReplyChart
      language={checked}
      body={body}
      label={label}
      resolve={resolve}
    />
  );
}

export function ReplyBlock({
  language,
  body,
}: {
  language: string;
  body: string;
}) {
  const facts = useContext(Reply);
  const resolve = useMemo(
    () => (id: string) => {
      const ref = parseAomiReference(id);
      return ref?.kind === "out" ? facts.get(id) : ref;
    },
    [facts],
  );
  if (language === "mermaid" && readFlow(body, resolve).ok)
    return <ReplyFlow body={body} label={label} resolve={resolve} />;
  if (language.startsWith("chart"))
    return <ChartBlock language={language} body={body} resolve={resolve} />;
  if (body.includes("out:"))
    return (
      <p className="text-muted-foreground type-meta">
        The source data could not be matched to this visual.
      </p>
    );
  return (
    <pre className="type-meta my-2 overflow-auto">
      <code>{body}</code>
    </pre>
  );
}
