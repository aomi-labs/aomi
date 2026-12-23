import { useOptionalAomiRuntime } from "@aomi-labs/react";
import type { TraceToolPart } from "@aomi-labs/client/trace";
import { type ReactNode } from "react";
import { ArrowRightIcon, CheckCircleIcon } from "@/icons/ui-icons";
import {
  tokenMark,
  useRegistryToken,
} from "@/composer/capability-composer/tokens";
import { traceIcon } from "../trace-icons";
import { grouped } from "../reply-flow";
import { Header, Network, Row, Rows, type Mark } from "./card";
import { NetworkFee } from "./network-fee";
import { linkedReceipt, type Pair, type receipt } from "./movement";

const status = (
  <span className="text-aomi-success flex items-center gap-1">
    <CheckCircleIcon className="size-3.5" />
    Confirmed
  </span>
);

function Amount({
  token,
  caption,
}: {
  token: Pair["sent"];
  caption: ReactNode;
}) {
  const Icon = traceIcon(token.icon, undefined, {
    symbol: token.symbol,
    badge: token.badge,
  });
  return (
    <div className="min-w-0">
      <div
        title={token.whole}
        className="type-body flex items-center gap-1 font-mono font-medium tabular-nums"
      >
        <Icon className="size-[1em] shrink-0" />
        <span>{grouped(token.whole)}</span>
      </div>
      <div className="text-aomi-muted mt-0.5">
        {token.symbol} {caption}
      </div>
    </div>
  );
}

export function Transfer({
  pair,
  Icon,
  estimate = false,
  minimum,
  fee,
  at,
}: {
  pair: Pair;
  Icon?: Mark;
  estimate?: boolean;
  minimum?: string;
  fee?: string;
  at?: number;
}) {
  const { sent, received } = pair;
  const bridge = sent.chain !== received.chain;
  const Output = traceIcon(received.icon, undefined, {
    symbol: received.symbol,
    badge: received.badge,
  });
  const title = estimate ? (bridge ? "Bridge quote" : "Swap quote") : "Swap";
  return (
    <>
      <Header
        Icon={Icon ?? traceIcon("glyph:quote")}
        title={title}
        detail={estimate ? "Estimate" : status}
      />
      <div className="my-3.5 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 [&>:last-child]:justify-self-end">
        <Amount token={sent} caption={estimate ? "in" : "sent"} />
        <ArrowRightIcon className="text-aomi-muted size-4 shrink-0" />
        <Amount token={received} caption={estimate ? "out" : "received"} />
      </div>
      <Rows>
        {bridge ? (
          <div className="text-aomi-muted grid grid-cols-[1fr_auto_1fr] items-center [&>:last-child]:justify-self-end">
            <Network chain={sent.chain} />
            <ArrowRightIcon className="size-3.5" />
            <Network chain={received.chain} />
          </div>
        ) : (
          <Row label="Network">
            <Network chain={sent.chain} />
          </Row>
        )}
        {minimum && (
          <Row label="Minimum received" mono>
            {minimum.endsWith(" " + received.symbol) ? (
              <>
                {minimum.slice(0, -received.symbol.length)}
                <Output className="mr-0.5 inline-block size-[1em] align-[-0.14em]" />
                {received.symbol}
              </>
            ) : (
              minimum
            )}
          </Row>
        )}
        {fee && <NetworkFee chain={sent.chain} fee={fee} at={at} />}
      </Rows>
    </>
  );
}

type Evidence = NonNullable<ReturnType<typeof receipt>>;
function Approval({
  approval,
  chain,
  Icon,
}: {
  approval: NonNullable<Evidence["approval"]>;
  chain: string;
  Icon: Mark;
}) {
  const row = useRegistryToken("", { chain, address: approval.address });
  const Coin = tokenMark(row?.icon ?? null, row?.symbol ?? "");
  return (
    <>
      <Header
        Icon={Icon}
        title={row ? row.symbol + " approval" : "Token approval"}
        detail={status}
      />
      {row ? (
        <div
          className="type-title-page mt-3 flex items-center gap-1.5 font-mono font-medium tabular-nums tracking-tight"
          title={approval.whole}
        >
          {grouped(approval.whole)} <Coin className="size-[1em] shrink-0" />{" "}
          {row.symbol}
        </div>
      ) : (
        <div className="text-aomi-muted mt-2 font-mono">{approval.address}</div>
      )}
    </>
  );
}

export function Transaction({
  href,
  tools,
  commitId,
  confirmed,
  chain,
  Icon,
  identifier,
  kind,
}: {
  href: string;
  tools?: readonly TraceToolPart[];
  commitId?: string;
  confirmed?: boolean;
  chain: string;
  Icon: Mark;
  identifier: string;
  kind: string;
}) {
  const runtime = useOptionalAomiRuntime();
  const events = runtime?.events ?? [];
  const evidence =
    kind !== "tx"
      ? undefined
      : tools
        ? linkedReceipt(events, href, chain, { tools })
        : confirmed && commitId
          ? linkedReceipt(
              runtime?.retainedEvents?.length
                ? [...runtime.retainedEvents, ...events]
                : events,
              href,
              chain,
              { commitId },
            )
          : undefined;
  if (evidence?.swap)
    return (
      <Transfer
        pair={evidence.swap}
        Icon={Icon}
        fee={evidence.fee}
        at={evidence.at}
      />
    );
  const name =
    kind === "tx" ? "Transaction" : kind === "block" ? "Block" : "Address";
  return (
    <>
      {evidence?.approval ? (
        <Approval approval={evidence.approval} chain={chain} Icon={Icon} />
      ) : (
        <Header
          Icon={Icon}
          title={name}
          detail={(evidence || confirmed) && status}
        />
      )}
      <Rows>
        <Row label="Network">
          <Network chain={chain} />
        </Row>
        {!evidence?.approval && (
          <Row label={kind === "tx" ? "ID" : name}>{identifier}</Row>
        )}
        {evidence?.fee && (
          <NetworkFee chain={chain} fee={evidence.fee} at={evidence.at} />
        )}
      </Rows>
    </>
  );
}
