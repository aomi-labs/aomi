"use client";

import type { ReactNode } from "react";
import { tokenChainLabel } from "@aomi-labs/client";
import {
  ShieldCheckIcon,
  ShieldIcon,
  ShieldWarningIcon,
} from "@/icons/ui-icons";
import { MarkStack } from "@/icons/mark-stack";
import { cn } from "@/lib/cn";
import { ChainMark } from "@/account/rules/rule-marks";
import { useProtected } from "./protection-context";

const SHIELDS = {
  on: [ShieldCheckIcon, "text-aomi-fg"],
  off: [ShieldIcon, "text-aomi-muted"],
  act: [ShieldWarningIcon, "text-aomi-warning-ink"],
} as const;

/** A check: the chain checks it. Empty: it does not. "!": you have to sign. */
export function Shield({
  is,
  className = "size-3.5",
}: {
  is: keyof typeof SHIELDS;
  className?: string;
}) {
  const [Icon, ink] = SHIELDS[is];
  return (
    <Icon
      aria-hidden
      data-shield={is}
      className={cn("shrink-0", ink, className)}
    />
  );
}

/** Three chain logos, then `+7`. */
export const ChainStack = ({ chains }: { chains: readonly string[] }) => (
  <span
    role="img"
    aria-label={chains.map(tokenChainLabel).join(", ")}
    className="inline-flex shrink-0 items-center"
  >
    <MarkStack
      marks={chains.map((chain) => (
        <ChainMark key={chain} chain={chain} className="size-3" />
      ))}
    />
  </span>
);

const tag = "inline-flex min-w-0 items-center gap-1";
export const OnChain = ({
  children = "On chain",
}: {
  children?: ReactNode;
}) => (
  <span className={cn(tag, "text-aomi-fg")}>
    <Shield is="on" />
    <span className="truncate">{children}</span>
  </span>
);
/** The owner still has to sign for these chains. */
export const NeedsSigning = ({ chains }: { chains: readonly string[] }) => (
  <span className={cn(tag, "text-aomi-warning-ink")}>
    <Shield is="act" />
    <span className="truncate">Sign {chainsShort(chains)}</span>
  </span>
);
const CantCheck = ({ chains }: { chains: readonly string[] }) => (
  <span className={cn(tag, "text-aomi-warning-ink")}>
    <Shield is="act" />
    <span className="truncate">Can’t check {chainsShort(chains)}</span>
  </span>
);
/** `Base`, `3 chains`. */
export const chainsShort = (chains: readonly string[]) =>
  chains.length === 1 ? tokenChainLabel(chains[0]!) : `${chains.length} chains`;

/** Who checks one line, from the server's coverage. */
export type Cover = {
  on_chain: readonly string[];
  waiting: readonly string[];
  /** Access only: where the owner signs each time. */
  you_sign?: readonly string[];
  /** Elsewhere it does what its text says, so the chains are named. */
  partly?: boolean;
  /** Where it can't be read: nothing else is said of a chain there. */
  unread?: readonly string[];
};

/** The chains a line names, by what is known: a chain that can't be read right
 * now never keeps its shield. */
function useHeld({ on_chain, you_sign = [], waiting, unread = [] }: Cover) {
  const { unread: silent } = useProtected();
  const named = [...new Set([...on_chain, ...you_sign])].filter(
    (chain) => !waiting.includes(chain),
  );
  return {
    on: named.filter(
      (chain) => !silent.includes(chain) && !unread.includes(chain),
    ),
    lost: [
      ...new Set([...unread, ...named.filter((one) => silent.includes(one))]),
    ],
  };
}

/**
 * Who checks a line: a shield where the chain does, "Sign Base" where the
 * owner still has to, else only Aomi. Used where protection is on or wanted.
 */
export function Held({
  cover,
  className,
}: {
  cover: Cover;
  className?: string;
}) {
  const { waiting } = cover;
  const { on, lost } = useHeld(cover);
  const part = waiting.length + lost.length > 0;
  return (
    <span
      data-held={part ? "sign" : on.length ? "chain" : "aomi"}
      className={cn("flex min-w-0 items-center gap-2", className)}
    >
      {on.length ? (
        // Beside a missing signature it names the chain that has it.
        <OnChain>
          {cover.partly
            ? `You sign on ${chainsShort(on)}`
            : part
              ? chainsShort(on)
              : undefined}
        </OnChain>
      ) : null}
      {waiting.length ? <NeedsSigning chains={waiting} /> : null}
      {lost.length ? <CantCheck chains={lost} /> : null}
      {on.length || part ? null : <span className="truncate">Aomi only</span>}
    </span>
  );
}

/** The same under a limit that counts on each chain by itself. */
export function HeldEach({ cover }: { cover: Cover }) {
  const { waiting } = cover;
  const { on, lost } = useHeld(cover);
  if (!on.length) return <Held cover={cover} />;
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-x-2">
      <OnChain>
        {on.length > 1 && !waiting.length && !lost.length
          ? "On each chain"
          : `On ${chainsShort(on)}`}
      </OnChain>
      {waiting.length ? <NeedsSigning chains={waiting} /> : null}
      {lost.length ? <CantCheck chains={lost} /> : null}
    </span>
  );
}
