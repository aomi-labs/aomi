"use client";

import type { ReactNode } from "react";
import {
  perWords,
  tokenChainLabel,
  type AomiRuleCatalog,
} from "@aomi-labs/client";
import { shortAddress } from "@/lib/format";
import { CaretRightIcon } from "@/icons/ui-icons";
import { cn } from "@/lib/cn";
import { ledgerTable } from "@/ui/aomi/ledger-table";
import { listGroupClass } from "@/ui/aomi/list-group";
import {
  Held,
  HeldEach,
  type Cover,
} from "@/account/protection/protection-marks";
import { useProtected } from "@/account/protection/protection-context";
import { LimitText, UseBar } from "./rule-details";
import { PlaceMark, RuleTokenMark } from "./rule-marks";
import {
  chainNames,
  countOf,
  grouped,
  NEAR,
  shareOf,
  tokenLabel,
  type EntryView,
  type LimitView,
} from "./rules-model";

export const rowColumns =
  "grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 @[36rem]:grid-cols-[1.1fr_1.15fr_1.15fr_0.7fr]";
/** A cell the name's column takes over on a phone. */
export const wideCell = "hidden min-w-0 flex-col gap-0.5 @[36rem]:flex";

export const RowTile = ({ children }: { children: ReactNode }) => (
  <span className="bg-aomi-surface rounded-control text-aomi-fg grid size-8 shrink-0 place-items-center">
    {children}
  </span>
);

const Caret = () => <CaretRightIcon size={14} className="shrink-0" />;
/** What holds for a row without a limit of its own. */
const noLimit = (everywhere: boolean) =>
  everywhere ? "Only Everywhere" : "No limit";

/** An Everywhere limit: what is left of it, first. */
export function LimitTile({
  view,
  catalog,
  onOpen,
}: {
  view: LimitView;
  catalog: AomiRuleCatalog | null;
  onOpen: () => void;
}) {
  const { limit, cover } = view;
  const count = countOf(view);
  const { shown } = useProtected();
  return (
    <button
      type="button"
      title={cover.text}
      onClick={onOpen}
      className={cn(
        listGroupClass,
        "hover:bg-aomi-hover focus-visible:ring-aomi-ring flex min-w-0 flex-col p-4 text-left transition-colors outline-none focus-visible:ring-2",
      )}
    >
      <span className="type-meta text-aomi-muted flex w-full items-center gap-1.5">
        <RuleTokenMark token={limit.token} catalog={catalog} />
        <span className="min-w-0 truncate">
          {tokenLabel(limit.token, catalog)} {perWords(limit.per)}
        </span>
        <CaretRightIcon size={14} className="ml-auto shrink-0" />
      </span>
      <span className="type-title-page mt-3 max-w-full truncate font-sans font-medium tracking-tight">
        {count
          ? `${grouped(count.left)} left`
          : `At most ${grouped(limit.amount)}`}
      </span>
      {count ? (
        <>
          <span className="type-meta text-aomi-muted mt-0.5 tabular-nums">
            {grouped(count.used)} of {grouped(count.of)} used
            {count.chain ? ` on ${tokenChainLabel(count.chain)}` : null}
          </span>
          <UseBar use={shareOf(count)} className="mt-3 w-full" />
        </>
      ) : null}
      {shown ? (
        <span className="type-meta text-aomi-muted mt-2.5 flex w-full">
          <HeldEach cover={cover} />
        </span>
      ) : null}
    </button>
  );
}

/** An app or address: whether it runs, its fullest limit, and how full. */
export function EntryRow({
  view: { kind, entry, name, access, limits },
  everywhere,
  catalog,
  onOpen,
}: {
  view: EntryView;
  /** An Everywhere limit holds for it too. */
  everywhere: boolean;
  catalog: AomiRuleCatalog | null;
  onOpen: () => void;
}) {
  const [first, ...more] = limits;
  const count = first && countOf(first);
  const { shown } = useProtected();
  const { on_chain, you_sign } = access;
  const held = {
    ...access,
    partly:
      !on_chain.length &&
      you_sign.length > 0 &&
      you_sign.length < entry.chains.length,
  };
  const limit = first ? (
    <>
      <LimitText view={first} catalog={catalog} />
      {more.length ? ` +${more.length}` : null}
    </>
  ) : (
    noLimit(everywhere)
  );
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(rowColumns, ledgerTable.row)}
    >
      <span className="flex min-w-0 items-center gap-3">
        <RowTile>
          <PlaceMark place={{ kind, who: entry.who }} className="size-5" />
        </RowTile>
        <span className="min-w-0">
          <span className="type-row text-aomi-fg block truncate font-medium">
            {name}
          </span>
          <span className="mt-0.5 block truncate">
            {kind === "address" && entry.name
              ? `${shortAddress(entry.who)} · `
              : null}
            {chainNames(entry.chains)}
          </span>
          <span className="mt-1.5 flex flex-col gap-1 @[36rem]:hidden">
            <span className="flex flex-wrap items-center gap-x-2">
              <span className="text-aomi-fg">{access.text}</span>
              {shown ? <Held cover={held} /> : null}
            </span>
            {first ? <span>{limit}</span> : null}
          </span>
        </span>
      </span>
      <span className={wideCell}>
        <span className="text-aomi-fg truncate">{access.text}</span>
        {shown ? <Held cover={held} /> : null}
      </span>
      <span className={wideCell}>
        <span className="truncate" title={first?.cover.text}>
          {limit}
        </span>
        {shown && first ? <Held cover={first.cover} /> : null}
      </span>
      <span className="flex items-center justify-end gap-2">
        {count ? (
          <span
            title={count.chain && `On ${tokenChainLabel(count.chain)}`}
            className="flex flex-col items-end gap-1.5 whitespace-nowrap tabular-nums"
          >
            <span>
              <span
                className={
                  shareOf(count) >= NEAR
                    ? "text-aomi-warning-ink"
                    : "text-aomi-fg"
                }
              >
                {grouped(count.used)}
              </span>{" "}
              / {grouped(count.of)}
            </span>
            <UseBar use={shareOf(count)} />
          </span>
        ) : (
          <span>–</span>
        )}
        <Caret />
      </span>
    </button>
  );
}

/** What holds for everything without a row, always first in its list. */
export function RestRow({
  icon,
  name,
  description,
  access,
  held,
  limit,
  onOpen,
}: {
  icon: ReactNode;
  name: string;
  description: string;
  access: string;
  /** Who checks it, once protection is on. */
  held?: Cover;
  limit?: { everywhere: boolean };
  /** Left out for what can't be changed. */
  onOpen?: () => void;
}) {
  const { shown } = useProtected();
  const content = (
    <>
      <span className="flex min-w-0 items-center gap-3">
        <span className="border-aomi-border text-aomi-muted rounded-control grid size-8 shrink-0 place-items-center border border-dashed">
          {icon}
        </span>
        <span className="min-w-0">
          <span className="type-row text-aomi-fg block truncate font-medium">
            {name}
          </span>
          <span className="mt-0.5 block truncate">{description}</span>
          <span className="mt-1.5 flex flex-wrap items-center gap-x-2 @[36rem]:hidden">
            <span className="text-aomi-fg">{access}</span>
            {shown && held ? <Held cover={held} /> : null}
          </span>
        </span>
      </span>
      <span className={wideCell}>
        <span className="text-aomi-fg truncate">{access}</span>
        {shown && held ? <Held cover={held} /> : null}
      </span>
      <span className={wideCell}>
        {limit ? noLimit(limit.everywhere) : null}
      </span>
      <span
        className={cn(
          "flex items-center justify-end gap-2",
          !onOpen && "pr-[22px]",
        )}
      >
        –{onOpen ? <Caret /> : null}
      </span>
    </>
  );
  const className = cn(rowColumns, ledgerTable.row);
  return onOpen ? (
    <button type="button" onClick={onOpen} className={className}>
      {content}
    </button>
  ) : (
    <div className={cn(className, "hover:before:opacity-0")}>{content}</div>
  );
}
