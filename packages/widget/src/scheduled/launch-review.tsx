"use client";

import { type ReactNode } from "react";
import {
  type Workflow,
  type WorkflowBinding,
  type WorkflowSchedule,
  shortAddress,
  tokenChainLabel,
} from "@aomi-labs/client";
import { tokenMark } from "@/composer/capability-composer/tokens";
import { LightningIcon } from "@/icons/ui-icons";
import { ReplyLabel, ReplyScope } from "@/thread/reply";
import { type ChosenToken } from "./assets";
import { ConditionProgram } from "./dialog";
import { inputLabel } from "./inputs";
import { type Wallets } from "./launch-inputs";
import { Mark } from "./mark";
import { localTime } from "./model";
import { AmountAsset, amountUnit, deployment } from "./quantity";
import { type Frequency } from "./schedule-fields";

function walletSummary(value: string, wallets: Wallets) {
  const wallet = wallets.find((w) => w.id === value);
  return (
    <span title={value} className="inline-flex items-center gap-1.5">
      {wallet?.leading}
      {wallet?.label} {shortAddress(value)}
    </span>
  );
}

export function ReviewSummary({
  review,
  wallets,
  workflow,
  frequency,
  tokens,
}: {
  review: WorkflowBinding | WorkflowSchedule;
  wallets: Wallets;
  workflow: Workflow;
  frequency: Frequency;
  tokens: Record<string, ChosenToken>;
}) {
  return (
    <>
      <div className="border-aomi-border rounded-card divide-aomi-border grid grid-cols-1 divide-y border px-3.5 [&>div]:py-3">
        {"trigger_at" in review && review.trigger_at != null && (
          <Pair
            name="Schedule"
            value={frequency + " · " + localTime(review.trigger_at)}
          />
        )}
        {"condition" in review && review.condition && (
          <>
            <Pair name="Trigger" value="Condition" />
            <Pair
              name="Frequency"
              value={review.condition.recurring ? "Recurring" : "Once"}
            />
          </>
        )}
        {workflow.inputs.map((i) => {
          const value = review.inputs[i.name];
          return (
            <Pair
              key={i.name}
              name={inputLabel(i.name)}
              value={
                i.type === "amount" && i.asset ? (
                  <AmountAsset input={i} tokens={tokens}>
                    {(token) => {
                      const Mark = token && tokenMark(token.icon, token.symbol);
                      const asset = deployment(i, review.inputs);
                      return (
                        <span
                          className="inline-flex flex-wrap items-center justify-end gap-1.5"
                          title={asset}
                        >
                          {Mark && <Mark className="size-4" />}
                          {value} {amountUnit(asset, token)}
                          {asset && (
                            <span className="text-aomi-muted">
                              {" "}
                              · {tokenChainLabel(asset.split("/")[0])}
                            </span>
                          )}
                        </span>
                      );
                    }}
                  </AmountAsset>
                ) : i.type === "split" ? (
                  i.options?.[0] +
                  " " +
                  value +
                  "% · " +
                  i.options?.[1] +
                  " " +
                  (100 - Number(value)) +
                  "%"
                ) : i.type === "token" ? (
                  <>
                    {tokens[i.name]?.symbol} ·{" "}
                    {tokenChainLabel(value.split("/")[0])}
                    <span className="type-address text-aomi-muted block font-normal">
                      {value}
                    </span>
                  </>
                ) : i.type === "wallet" ? (
                  walletSummary(value, wallets)
                ) : i.type === "chain" ? (
                  tokenChainLabel(value)
                ) : (
                  value
                )
              }
            />
          );
        })}
        {!!workflow.packages?.length && (
          <Pair
            name={workflow.packages.length === 1 ? "Package" : "Packages"}
            value={
              <ReplyScope tools={[]}>
                <span className="flex flex-wrap justify-end gap-x-3 gap-y-1">
                  {workflow.packages.map((id) => (
                    <ReplyLabel key={id} id={"package:" + id} />
                  ))}
                </span>
              </ReplyScope>
            }
          />
        )}
        {review.permission === "automatic" && review.wallet && (
          <Pair
            name="Signing wallet"
            value={walletSummary(review.wallet, wallets)}
          />
        )}
        {review.permission !== "read" && (
          <Pair
            name="Signing"
            value={
              review.permission === "automatic"
                ? "Automatic"
                : "Review each run"
            }
          />
        )}
      </div>
      {review.permission === "automatic" && (
        <p className="type-row flex gap-2">
          <LightningIcon className="mt-0.5 size-4 shrink-0" />
          Allow this version and inputs to run without asking when your agent
          wallet allows Instant. Wallet Rules still apply at signing.
        </p>
      )}
      {"condition" in review && review.condition && (
        <>
          <ConditionProgram program={review.condition.program} />
          <p className="type-meta text-aomi-muted">
            This creates a separate schedule. The original schedule stays
            unchanged.
          </p>
        </>
      )}
      <p className="type-meta text-aomi-muted">
        {review.permission === "ask"
          ? "Open each reminder in Runs for a fresh simulation. Nothing is sent until you sign."
          : review.permission === "automatic"
            ? "Saving enables future runs. Nothing is sent now."
            : "Each report will appear in Runs."}
      </p>
    </>
  );
}

export function Pair({ name, value }: { name: ReactNode; value: ReactNode }) {
  return (
    <div className="type-row flex min-w-0 items-start justify-between gap-3 [overflow-wrap:anywhere]">
      <span className="text-aomi-muted max-w-[48%] shrink-0">{name}</span>
      <span className="min-w-0 text-right font-medium">{value}</span>
    </div>
  );
}
