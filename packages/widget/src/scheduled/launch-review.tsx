"use client";

import {
  type Workflow,
  type WorkflowSchedule,
  shortAddress,
  tokenChainLabel,
} from "@aomi-labs/client";
import { tokenMark } from "@/composer/capability-composer/tokens";
import { LightningIcon } from "@/icons/ui-icons";
import { Fact } from "@/ui/aomi/fact";
import { type ChosenToken } from "./assets";
import {
  ConditionProgram,
  Disclosure,
  Facts,
  Folds,
  Section,
  Statement,
} from "./dialog";
import { inputLabel } from "./inputs";
import { type Wallets } from "./launch-inputs";
import { askFirst, cadence, permissionLabel } from "./model";
import { PackageNames, repeats, whenCondition } from "./plan";
import { AmountAsset, amountUnit, deployment } from "./quantity";
import { When } from "./when";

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
  tokens,
}: {
  review: WorkflowSchedule;
  wallets: Wallets;
  workflow: Workflow;
  tokens: Record<string, ChosenToken>;
}) {
  return (
    <>
      <Section label="Starts">
        {review.condition ? (
          <Statement detail={repeats(review.condition.recurring)}>
            {whenCondition(review.condition.summary)}
          </Statement>
        ) : (
          <Statement
            detail={
              <>
                First run <When at={review.trigger_at} inline />
              </>
            }
          >
            {cadence({ recurrence_seconds: null, ...review }) ?? "Once"}
          </Statement>
        )}
      </Section>
      <Facts>
        {workflow.inputs.map((i) => {
          const value = review.inputs[i.name];
          return (
            <Fact key={i.name} label={inputLabel(i.name)}>
              {i.type === "amount" && i.asset ? (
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
                  <span className="type-address text-aomi-muted" title={value}>
                    {shortAddress(value.split("/")[1]!)}
                  </span>
                </>
              ) : i.type === "wallet" ? (
                walletSummary(value, wallets)
              ) : i.type === "chain" ? (
                tokenChainLabel(value)
              ) : (
                value
              )}
            </Fact>
          );
        })}
        {!!workflow.packages?.length && (
          <Fact label={workflow.packages.length === 1 ? "Package" : "Packages"}>
            <PackageNames ids={workflow.packages} />
          </Fact>
        )}
        {review.permission === "automatic" && review.wallet && (
          <Fact label="Signing wallet">
            {walletSummary(review.wallet, wallets)}
          </Fact>
        )}
        {review.permission !== "read" && (
          <Fact label="Signing">{permissionLabel(review.permission)}</Fact>
        )}
      </Facts>
      {review.permission === "automatic" && (
        <p className="type-row flex gap-2">
          <LightningIcon className="mt-0.5 size-4 shrink-0" />
          Allow this version and inputs to run without asking when your agent
          wallet allows Instant. Wallet Rules still apply at signing.
        </p>
      )}
      <p className="text-aomi-muted">
        {review.permission === "ask"
          ? askFirst(workflow) + " Nothing is sent until you sign."
          : review.permission === "automatic"
            ? "Saving enables future runs. Nothing is sent now."
            : "Each report will appear in Runs."}
        {review.condition && " The original schedule stays unchanged."}
      </p>
      {review.condition && (
        <Folds>
          <Disclosure title="View code">
            <ConditionProgram program={review.condition.program} />
          </Disclosure>
        </Folds>
      )}
    </>
  );
}
