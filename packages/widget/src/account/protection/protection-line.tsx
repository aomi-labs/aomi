"use client";

import type { ReactNode } from "react";
import { tokenChainLabel } from "@aomi-labs/client";
import {
  ShieldCheckIcon,
  ShieldIcon,
  ShieldWarningIcon,
} from "@/icons/ui-icons";
import { cn } from "@/lib/cn";
import { ActionRow } from "@/ui/aomi/action-row";
import { AomiButton } from "@/ui/aomi/button";
import { listGroupClass } from "@/ui/aomi/list-group";
import { OwnerStrip } from "./owner-strip";
import { ChainStack, Shield } from "./protection-marks";
import {
  chainWords,
  openChains,
  protectedChains,
  type ProtectionStanding,
} from "./protection-model";
import { ownedFamilies, ownersOf } from "./protection-owners";
import type { ProtectionFlow } from "./use-protection-flow";

type Said = {
  shield: "on" | "off" | "act";
  title: ReactNode;
  below?: string;
  action?: string;
};

const say = (standing: ProtectionStanding): Said => {
  switch (standing.is) {
    case "sign":
      return standing.rules
        ? {
            shield: "act",
            title:
              standing.chains.length === 1 ? (
                `Sign for ${tokenChainLabel(standing.chains[0]!)} to finish your change`
              ) : (
                <>
                  Sign for <ChainStack chains={standing.chains} /> to finish
                  your change
                </>
              ),
            below: standing.text ?? undefined,
            action: "Continue",
          }
        : {
            shield: "act",
            title: (
              <>
                Sign on <ChainStack chains={standing.chains} /> to finish
                protection
              </>
            ),
            below: "Until then only Aomi checks there.",
            action: "Continue",
          };
    case "wait":
      return {
        shield: "off",
        title: `Waiting for ${chainWords(standing.chains)}`,
        action: "Open",
      };
    case "unread":
      return {
        shield: "act",
        title: standing.chain.text,
        action: "Try again",
      };
    case "on":
      return {
        shield: "on",
        title: (
          <>
            Protected by on-chain rules on{" "}
            <ChainStack chains={standing.chains} />
          </>
        ),
        action: "Manage",
      };
    case "off":
      return {
        shield: "off",
        title: "On-chain protection is off",
        below: "Aomi checks everything on this page.",
        action: "Turn on",
      };
  }
};

/** Above the rules: who checks them, and the one thing to do about it. */
export function ProtectionLine({
  flow,
  readOnly,
}: {
  flow: ProtectionFlow;
  readOnly: boolean;
}) {
  const { protection, standing, failed, error } = flow;
  const said: Said | null = failed
    ? {
        shield: "off",
        title: "Can’t check on-chain protection right now",
        action: "Try again",
      }
    : standing && say(standing);
  if (!said) return null;
  const canAct =
    failed ||
    (!readOnly &&
      (standing?.is !== "off" ||
        Boolean(protection && openChains(protection).length)));
  const act = said.shield === "act";
  return (
    <section
      aria-label="On-chain protection"
      data-protection={failed ? "failed" : standing!.is}
      className={cn(
        listGroupClass,
        "type-meta flex min-h-12 items-center gap-2.5 py-2 pr-2.5 pl-4",
      )}
    >
      <Shield is={said.shield} className="size-4" />
      <span className="min-w-0 flex-1">
        <span
          className={cn(
            "flex flex-wrap items-center gap-x-1.5 font-medium",
            act ? "text-aomi-warning-ink" : "text-aomi-fg",
          )}
        >
          {said.title}
        </span>
        {said.below ? (
          <span className="text-aomi-muted block">{said.below}</span>
        ) : null}
        {error ? (
          <span role="alert" className="text-aomi-danger block">
            {error}
          </span>
        ) : null}
      </span>
      {canAct && said.action ? (
        <AomiButton
          size="sm"
          variant={act ? "primary" : undefined}
          onClick={failed ? flow.retry : flow.act}
        >
          {said.action}
        </AomiButton>
      ) : null}
    </section>
  );
}

/** The same in an agent wallet's settings, with its owners once it is on. */
export function ProtectionRow({
  flow,
  readOnly,
}: {
  flow: ProtectionFlow;
  readOnly: boolean;
}) {
  const { protection, standing, error } = flow;
  if (!protection || !standing) return null;
  const on = protectedChains(protection);
  if (standing.is === "off" && !openChains(protection).length) return null;
  const act = standing.is === "sign" || standing.is === "unread";
  return (
    <>
      <ActionRow
        icon={
          act ? ShieldWarningIcon : on.length ? ShieldCheckIcon : ShieldIcon
        }
        label="On-chain protection"
        description={
          error ? (
            <span role="alert" className="text-aomi-danger">
              {error}
            </span>
          ) : standing.is === "sign" ? (
            <span className="text-aomi-warning-ink">
              Sign on {chainWords(standing.chains)} to finish
            </span>
          ) : standing.is === "wait" ? (
            `Waiting for ${chainWords(standing.chains)}`
          ) : standing.is === "unread" ? (
            <span className="text-aomi-warning-ink">{standing.chain.text}</span>
          ) : undefined
        }
        value={
          on.length ? (
            <span className="flex items-center gap-2">
              <ChainStack chains={on} />
              On
            </span>
          ) : (
            "Off"
          )
        }
        step
        disabled={readOnly && standing.is === "off"}
        onClick={flow.act}
      />
      {on.length ? (
        <OwnerStrip
          owners={ownersOf(protection)}
          families={ownedFamilies(protection)}
          signed
          onPick={readOnly ? undefined : flow.pickOwner}
        />
      ) : null}
    </>
  );
}
