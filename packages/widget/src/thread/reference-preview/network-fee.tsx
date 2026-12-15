import { useEffect, useState } from "react";
import type { PriceHistoryResponse } from "@aomi-labs/client";
import { gasAsset, gasToken } from "@/controls/network-metadata";
import { shownAmount } from "@aomi-labs/client/trace";
import { formatUsd } from "@/portfolio/model";
import { useOptionalPortfolio } from "@/portfolio/portfolio-context";
import { ExactAmount } from "@/ui/exact-amount";
import { Row } from "./card";

const hour = 3600;
const day = 24 * hour;

function feeUsd(value: number) {
  if (value < 0.0001) return "< $0.0001";
  return "≈ " + (value < 0.01 ? "$" + value.toFixed(4) : formatUsd(value));
}

export function NetworkFee({
  chain,
  fee,
  at,
}: {
  chain: string;
  fee: string;
  at?: number;
}) {
  const portfolio = useOptionalPortfolio();
  const match = /^(\d+(?:\.\d+)?) (\S+)$/.exec(fee);
  const amount = Number(match?.[1]);
  const asset =
    match &&
    match[2] === gasToken(chain) &&
    amount > 0 &&
    Number.isFinite(amount)
      ? gasAsset(chain)
      : undefined;
  const age = at ? Date.now() / 1000 - at : Infinity;
  const span =
    age <= 7 * day
      ? "7d"
      : age <= 30 * day
        ? "30d"
        : age <= 365 * day
          ? "1y"
          : undefined;
  // The portfolio cache shares a series across receipt hovers.
  const history = portfolio?.history;
  const [series, setSeries] = useState<PriceHistoryResponse>();
  useEffect(() => {
    if (!asset || !span || !history) return;
    let active = true;
    history(asset, span).then(
      (result) => {
        if (active) setSeries(result);
      },
      () => {},
    ); // The native fee remains available without price coverage.
    return () => {
      active = false;
    };
  }, [asset, history, span]);

  // A stale series must not turn today's price into a historical fee.
  const interval = span === "7d" ? hour : span === "30d" ? 4 * hour : day;
  const point =
    at && asset && series?.asset === asset && series.span === span
      ? series.points.findLast(
          ([time]) => time <= at && at - time <= interval + hour,
        )
      : undefined;
  const usd = amount * (point?.[1] ?? 0);
  const shown =
    usd > 0 && Number.isFinite(usd)
      ? feeUsd(usd)
      : match
        ? shownAmount(match[1]) + " " + match[2]
        : fee;
  return (
    <Row label="Network fee">
      <ExactAmount shown={shown} exact={fee} />
    </Row>
  );
}
