"use client";

import { Fragment, type ReactNode } from "react";
import {
  limitUse,
  perWords,
  tokenChainLabel,
  type AomiRuleCatalog,
  type AomiRules,
} from "@aomi-labs/client";
import { cn } from "@/lib/cn";
import { DetailColumns, DetailSection } from "@/portfolio/detail-sheet";
import { SheetFooter, SheetHeader } from "@/ui/aomi/aomi-sheet";
import { AomiButton } from "@/ui/aomi/button";
import { Fact, Facts } from "@/ui/aomi/fact";
import { ScrollRows } from "@/ui/aomi/scroll-rows";
import { useProtected } from "@/account/protection/protection-context";
import {
  Held,
  Shield,
  type Cover,
} from "@/account/protection/protection-marks";
import { ChainMark, PlaceMark, RuleTokenMark } from "./rule-marks";
import {
  chainNames,
  everywhereLimits,
  grouped,
  NEAR,
  tokenLabel,
  type EntryView,
  type LimitView,
} from "./rules-model";

/** How much of a limit is used; amber near its end. */
export const UseBar = ({
  use,
  className = "w-20",
}: {
  use: number;
  className?: string;
}) => (
  <span
    aria-hidden
    className={cn(
      "bg-aomi-border block h-1 overflow-hidden rounded-full",
      className,
    )}
  >
    <span
      className={cn(
        "block h-full rounded-full",
        use >= NEAR ? "bg-aomi-warning" : "bg-aomi-accent",
      )}
      style={{ width: `${use * 100}%` }}
    />
  </span>
);

/** The server's words for a limit, its amount in the darker ink. */
export function LimitText({
  view: { limit, cover },
  catalog,
}: {
  view: LimitView;
  catalog: AomiRuleCatalog | null;
}) {
  const symbol = tokenLabel(limit.token, catalog);
  const amount = [limit.amount, grouped(limit.amount)]
    .map((digits) => `${digits} ${symbol}`)
    .find((words) => cover.text.includes(words));
  if (!amount) return <span className="text-aomi-fg">{cover.text}</span>;
  const [before, after] = cover.text.split(amount, 2);
  return (
    <>
      {before}
      <span className="text-aomi-fg">{amount}</span>
      {after}
    </>
  );
}

function Meter({
  view,
  catalog,
}: {
  view: LimitView;
  catalog: AomiRuleCatalog | null;
}) {
  const { limit, cover } = view;
  const use = limitUse(limit, cover);
  return (
    <div className="py-3 first:pt-1">
      <div className="type-row flex items-center gap-2 font-normal">
        <RuleTokenMark token={limit.token} catalog={catalog} />
        <span className="text-aomi-muted min-w-0 flex-1 [overflow-wrap:anywhere]">
          <LimitText view={view} catalog={catalog} />
        </span>
      </div>
      {use === null ? null : (
        <>
          <UseBar use={use} className="mt-2.5 w-full" />
          <div className="type-meta text-aomi-muted mt-1.5 flex justify-between tabular-nums">
            <span>{grouped(cover.used!)} used</span>
            {cover.left === undefined ? null : (
              <span>{grouped(cover.left)} left</span>
            )}
          </div>
        </>
      )}
    </div>
  );
}

const Columns = ({
  aside,
  children,
}: {
  aside: ReactNode;
  children: ReactNode;
}) => (
  <div className="min-h-0 overflow-y-auto px-5 pt-2 pb-5">
    {aside ? (
      <DetailColumns aside={aside}>{children}</DetailColumns>
    ) : (
      <div className="flex flex-col gap-6">{children}</div>
    )}
  </div>
);

type DetailProps = {
  rules: AomiRules;
  catalog: AomiRuleCatalog | null;
  onClose: () => void;
  /** Left out for rules that can only be read. */
  onEdit?: () => void;
  onRemove: () => void;
};

const Actions = ({
  onEdit,
  onRemove,
}: Pick<DetailProps, "onEdit" | "onRemove">) =>
  onEdit ? (
    <SheetFooter>
      <AomiButton
        variant="danger-outline"
        className="mr-auto"
        onClick={onRemove}
      >
        Remove
      </AomiButton>
      <AomiButton variant="primary" data-page-focus onClick={onEdit}>
        Edit
      </AomiButton>
    </SheetFooter>
  ) : null;

/** Who checks a section, at the right of its title. */
const side = (cover: Cover) => (
  <span className="type-meta text-aomi-muted">
    <Held cover={cover} />
  </span>
);
/** One word for a row's limits: a chain counts only if it has them all. */
const sameCover = (limits: readonly LimitView[]): Cover => ({
  on_chain: (limits[0]?.cover.on_chain ?? []).filter((chain) =>
    limits.every(({ cover }) => cover.on_chain.includes(chain)),
  ),
  waiting: [...new Set(limits.flatMap(({ cover }) => cover.waiting))],
});

/** A limit's chains, with what each one counted itself. */
const EachChain = ({ view: { limit, cover } }: { view: LimitView }) => (
  <Chains
    chains={[...cover.on_chain, ...cover.waiting]}
    aside={(chain) => {
      const use = cover.per_chain?.find((one) => one.chain === chain);
      return use ? (
        <>
          <span className="type-meta text-aomi-muted tabular-nums">
            {grouped(use.used)} of {grouped(limit.amount)}
          </span>
          <UseBar use={limitUse(limit, use) ?? 0} className="w-16" />
        </>
      ) : null;
    }}
  />
);

const Chains = ({
  chains,
  aside,
}: {
  chains: readonly string[];
  aside?: (chain: string) => ReactNode;
}) => (
  <ScrollRows rows={4} label="Chains">
    {chains.map((chain) => (
      <div
        key={chain}
        className="type-row flex min-h-10 items-center gap-2 font-normal"
      >
        <ChainMark chain={chain} />
        <span className="min-w-0 flex-1 truncate">
          {tokenChainLabel(chain)}
        </span>
        {aside?.(chain)}
      </div>
    ))}
  </ScrollRows>
);

/** One Everywhere limit: what it is, how much is left, and what happens over it. */
export function LimitDetail({
  view,
  rules,
  catalog,
  onClose,
  ...actions
}: DetailProps & { view: LimitView }) {
  const { limit } = view;
  const symbol = tokenLabel(limit.token, catalog);
  const { shown } = useProtected();
  const chains = view.cover.on_chain;
  return (
    <>
      <SheetHeader
        title={symbol}
        description={`Everywhere · ${rules.wallet.name}`}
        mark={
          <RuleTokenMark
            token={limit.token}
            catalog={catalog}
            className="size-5"
          />
        }
        onClose={onClose}
      />
      <Columns
        aside={
          <DetailSection title="If it does not fit">
            <Facts dense>
              <Fact
                label={`Over ${grouped(limit.amount)}${chains.length ? " in all" : ` ${symbol}`}`}
              >
                Aomi asks you
              </Fact>
              {chains.length ? (
                <Fact
                  label={`Over ${grouped(limit.amount)} on ${chains.length === 1 ? chainNames(chains) : "one chain"}`}
                >
                  You sign
                </Fact>
              ) : null}
            </Facts>
          </DetailSection>
        }
      >
        <DetailSection title="Limit">
          <Meter view={view} catalog={catalog} />
        </DetailSection>
        {shown && chains.length + view.cover.waiting.length ? (
          <DetailSection
            title={chains.length > 1 ? "On each chain" : "On chain"}
            side={side(view.cover)}
          >
            <EachChain view={view} />
          </DetailSection>
        ) : null}
      </Columns>
      <Actions {...actions} />
    </>
  );
}

/** One app or address: where it runs, its limits, and what is left Everywhere. */
export function EntryDetail({
  view,
  rules,
  catalog,
  onClose,
  ...actions
}: DetailProps & { view: EntryView }) {
  const { kind, entry, name, access, limits } = view;
  const asks = entry.access === "ask";
  const { shown } = useProtected();
  return (
    <>
      <SheetHeader
        title={name}
        description={`${rules.wallet.name} · ${chainNames(entry.chains)}`}
        mark={<PlaceMark place={{ kind, who: entry.who }} className="size-5" />}
        onClose={onClose}
      />
      <Columns aside={<EverywhereLeft {...{ view, rules, catalog }} />}>
        {kind === "address" ? (
          <DetailSection title="Address">
            <div className="type-figure flex min-h-10 items-center break-all">
              {entry.who}
            </div>
          </DetailSection>
        ) : null}
        <DetailSection
          title={
            asks
              ? access.text
              : kind === "app"
                ? "May run on"
                : "May get money on"
          }
          side={shown ? side(access) : undefined}
        >
          <Chains chains={entry.chains} />
        </DetailSection>
        {limits.length ? (
          <DetailSection
            title={limits.length > 1 ? "Limits" : "Limit"}
            side={shown ? side(sameCover(limits)) : undefined}
          >
            <div className="divide-aomi-border-soft divide-y">
              {limits.map((limit) => (
                <Meter key={limit.limit.id} view={limit} catalog={catalog} />
              ))}
            </div>
          </DetailSection>
        ) : null}
      </Columns>
      <Actions {...actions} />
    </>
  );
}

/** The Everywhere limits this row's tokens count toward; all of them for a
 * row without a limit of its own. */
function EverywhereLeft({
  view: { kind, entry, limits },
  rules,
  catalog,
}: {
  view: EntryView;
  rules: AomiRules;
  catalog: AomiRuleCatalog | null;
}) {
  const own = new Set(limits.map(({ limit }) => limit.token));
  const all = everywhereLimits(rules);
  const shown = all.filter(({ limit }) => !own.size || own.has(limit.token));
  if (!shown.length) return null;
  return (
    <DetailSection
      title={
        kind === "app"
          ? "Spending counts toward Everywhere"
          : "Counts toward Everywhere"
      }
    >
      <Facts dense>
        {shown.map(({ limit, cover }) => {
          const twice =
            shown.filter((one) => one.limit.token === limit.token).length > 1;
          const symbol = tokenLabel(limit.token, catalog);
          const per = twice ? ` ${perWords(limit.per)}` : null;
          const here = cover.per_chain?.filter(({ chain }) =>
            entry.chains.includes(chain),
          );
          return (
            <Fragment key={limit.id}>
              <Fact
                label={
                  cover.left === undefined ? "At most" : "Left on all chains"
                }
              >
                {grouped(cover.left ?? limit.amount)} {symbol}
                {cover.left === undefined ? ` ${perWords(limit.per)}` : per}
              </Fact>
              {here?.map(({ chain, left }) => (
                <Fact key={chain} label={`Left on ${tokenChainLabel(chain)}`}>
                  <span className="inline-flex items-center gap-1.5">
                    {grouped(left)} {symbol}
                    {per} <Shield is="on" />
                  </span>
                </Fact>
              ))}
            </Fragment>
          );
        })}
      </Facts>
    </DetailSection>
  );
}
