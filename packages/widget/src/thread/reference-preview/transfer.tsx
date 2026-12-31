import type { WalletTransaction } from "@aomi-labs/client";
import { useEffect, useState, type ReactNode } from "react";
import { ArrowRightIcon, CheckCircleIcon } from "@/icons/ui-icons";
import { useOptionalPortfolio } from "@/portfolio/portfolio-context";
import { TransactionCard } from "@/portfolio/transaction";
import { LoadingLine } from "@/ui/aomi/loading-pane";
import { traceIcon } from "../trace-icons";
import { grouped } from "../reply-flow";
import { Header, Network, Row, Rows, type Mark } from "./card";
import type { Pair } from "./movement";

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
        className="type-body flex items-center gap-1 font-medium tabular-nums"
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

/** A quoted swap or bridge, from the route's own facts. */
export function Transfer({
  pair,
  minimum,
}: {
  pair: Pair;
  minimum?: string;
}) {
  const { sent, received } = pair;
  const bridge = sent.chain !== received.chain;
  const Output = traceIcon(received.icon, undefined, {
    symbol: received.symbol,
    badge: received.badge,
  });
  const title = bridge ? "Bridge quote" : "Swap quote";
  return (
    <>
      <Header
        Icon={traceIcon("glyph:quote")}
        title={title}
        detail="Estimate"
      />
      <div className="my-3.5 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 [&>:last-child]:justify-self-end">
        <Amount token={sent} caption="in" />
        <ArrowRightIcon className="text-aomi-muted size-4 shrink-0" />
        <Amount token={received} caption="out" />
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
          <Row label="Minimum received">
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
      </Rows>
    </>
  );
}

/** A transaction, block or address link. A transaction is read from its
 * network by the backend; until it answers, and when its network does not have
 * it yet, the card says what the link itself does. */
export function Transaction({
  hash,
  wallet,
  confirmed,
  chain,
  Icon,
  identifier,
  kind,
}: {
  /** The whole hash or signature of a `tx`. */
  hash?: string;
  /** Whose side to read it from; its sender's without it. */
  wallet?: string;
  confirmed?: boolean;
  chain: string;
  Icon: Mark;
  identifier: string;
  kind: string;
}) {
  const portfolio = useOptionalPortfolio();
  const read = portfolio?.transaction;
  const asked = kind === "tx" && !!hash && !!read;
  const [answer, setAnswer] = useState<WalletTransaction | "none">();
  useEffect(() => {
    if (!asked) return;
    let active = true;
    read({ chain, hash, wallet }).then(
      (tx) => {
        if (active) setAnswer(tx);
      },
      () => {
        if (active) setAnswer("none");
      },
    );
    return () => {
      active = false;
    };
  }, [asked, read, chain, hash, wallet]);
  if (portfolio && answer && answer !== "none")
    return <TransactionCard tx={answer} wallets={portfolio.wallets} />;
  const name =
    kind === "tx" ? "Transaction" : kind === "block" ? "Block" : "Address";
  return (
    <>
      <Header Icon={Icon} title={name} detail={confirmed && status} />
      {asked && !answer && (
        <div
          role="status"
          aria-label="Reading the transaction"
          className="mt-3 flex h-10 items-center justify-between"
        >
          <LoadingLine className="w-28" />
          <LoadingLine className="w-16" />
        </div>
      )}
      <Rows>
        <Row label="Network">
          <Network chain={chain} />
        </Row>
        <Row label={kind === "tx" ? "ID" : name}>{identifier}</Row>
      </Rows>
    </>
  );
}
