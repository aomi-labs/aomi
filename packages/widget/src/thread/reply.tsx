import { useTraceAttribution } from "@/thread/trace-attribution";
import { WorkflowLink } from "@/scheduled/workflow-link";
import { useContext, useMemo, type ReactNode } from "react";
import {
  parseAomiReference,
  replyFacts,
  shortAddress,
  tokenChainLabel,
} from "@aomi-labs/client";
import { useMessage, useThread, type ThreadState } from "@assistant-ui/react";
import { packageName, type TraceToolPart } from "@aomi-labs/client/trace";
import { useOptionalPortfolio } from "@/portfolio/portfolio-context";
import { traceIcon } from "./trace-icons";
import { plainReplyLabels } from "./reply-markdown";
import { ReplyFlow } from "./reply-flow";
import { ReplyChart } from "./reply-chart";
import { PlanCards, planRows } from "./reply-plan";
import { Preview } from "./reference-preview/card";
import {
  Reply,
  FactLabel,
  RegistryLabel,
  ReplyLink,
  OwnedLabel,
  marked,
  linkFor,
} from "./reference-preview/labels";
import { NetworkDetail, PackageDetail } from "./reference-preview/identity";

export function ReplyScope({
  children,
  tools: scoped,
}: {
  children: ReactNode;
  tools?: readonly TraceToolPart[];
}) {
  const selector = useMemo(() => {
    let previous: TraceToolPart[] = [];
    return ({ content }: { content: readonly unknown[] }) => {
      const tools = content.filter(
        (part): part is TraceToolPart =>
          !!part &&
          typeof part === "object" &&
          "type" in part &&
          part.type === "tool-call",
      );
      if (
        tools.length !== previous.length ||
        tools.some((tool, i) => tool !== previous[i])
      )
        previous = tools;
      return previous;
    };
  }, []);
  const parent = useMessage({ optional: true, selector });
  const tools = scoped ?? parent ?? [];
  const scope = useMemo(() => ({ tools, facts: replyFacts(tools) }), [tools]);
  return <Reply.Provider value={scope}>{children}</Reply.Provider>;
}

export function ReplyLabel({ id }: { id: string }) {
  const { facts } = useContext(Reply)!;
  const portfolio = useOptionalPortfolio();
  const { packages } = useTraceAttribution();
  const ref = parseAomiReference(id);
  if (!ref) return <>{id}</>;
  const fact =
    ref.kind === "out"
      ? facts.get(id)
      : Array.from(facts.values()).find((f) => f?.entity === id);
  const chip = fact?.chip;
  if (ref.kind === "out" && chip?.kind === "wallet") {
    const name = chip.label || (chip.address && shortAddress(chip.address));
    if (name) return marked(name, traceIcon(chip.icon));
  }
  if (ref.kind === "out" && chip?.kind === "address")
    return <>{shortAddress(chip.address)}</>;
  if (ref.kind === "out" && chip?.kind === "text") return <>{chip.label}</>;
  if (chip && (chip.kind === "token" || chip.kind === "contract")) {
    return <FactLabel fact={fact!} id={id} />;
  }
  switch (ref.kind) {
    case "workflow":
    case "schedule":
    case "run":
      return <WorkflowLink kind={ref.kind} value={ref.value} />;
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
    case "package": {
      // Old replies may contain synthetic IDs made from a venue name.
      // Only a catalog or portfolio match can supply package identity.
      const name =
        portfolio?.packageNames.get(ref.value) ??
        packages?.find((item) => item.id === ref.value)?.label;
      if (!name) return <>{packageName(ref.value)}</>;
      const Icon = traceIcon(id, packages);
      return (
        <Preview
          card={<PackageDetail id={ref.value} name={name} Icon={Icon} />}
        >
          {marked(name, Icon)}
        </Preview>
      );
    }
    case "chain": {
      const name = tokenChainLabel(ref.value);
      const Icon = traceIcon("chain:" + ref.value);
      return (
        <Preview
          card={<NetworkDetail chain={ref.value} name={name} Icon={Icon} />}
        >
          {marked(name, Icon)}
        </Preview>
      );
    }
    case "asset":
      return <RegistryLabel symbol={ref.value.toUpperCase()} />;
    case "token":
      return <RegistryLabel chain={ref.chain} address={ref.address} />;
    case "holding":
    case "position":
    case "wallet":
      return <OwnedLabel id={id} />;
    case "tx":
    case "contract": {
      return (
        <ReplyLink
          href={linkFor(
            ref.chain,
            ref.address,
            ref.kind === "tx" ? "tx" : "address",
          )}
        >
          {shortAddress(ref.address)}
        </ReplyLink>
      );
    }
    case "out":
      return <EarlierLabel id={id} />;
  }
}

/** A label from an earlier answer: the model still sees it, and its handle is
 * unique to the call that made it. */
function EarlierLabel({ id }: { id: string }) {
  const fact = useThread({
    optional: true,
    selector: ({ messages }: ThreadState) => {
      for (const { content } of messages) {
        const found = replyFacts(content).get(id);
        if (found) return found;
      }
      return undefined;
    },
  });
  const chip = fact?.chip;
  if (chip?.kind === "text") return <>{chip.label}</>;
  if (chip?.kind === "token" || chip?.kind === "contract")
    return <FactLabel fact={fact!} />;
  return <span className="text-muted-foreground">Reference unavailable</span>;
}

function label(id: string, source?: string) {
  if (source) return <ReplyLabel id={source} />;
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
  const messageId = useMessage({
    optional: true,
    selector: (s: { id: string }) => s.id,
  });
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
  const { facts } = useContext(Reply)!;
  const resolve = useMemo(
    () => (id: string) => {
      const ref = parseAomiReference(id);
      return ref?.kind === "out" ? facts.get(id) : ref;
    },
    [facts],
  );
  if (language.startsWith("chart"))
    return <ChartBlock language={language} body={body} resolve={resolve} />;
  const fallback = body.includes("out:") ? (
    <p className="text-muted-foreground type-meta">
      The source data could not be matched to this visual.
    </p>
  ) : (
    <pre className="type-meta my-2 overflow-auto">
      <code>{plainReplyLabels(body)}</code>
    </pre>
  );
  if (language === "plan") {
    const rows = planRows(body);
    return rows.length ? <PlanCards rows={rows} /> : fallback;
  }
  return language === "mermaid" ? (
    <ReplyFlow
      body={body}
      label={label}
      resolve={resolve}
      fallback={fallback}
    />
  ) : (
    fallback
  );
}
