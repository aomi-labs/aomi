"use client";

import type { ReactNode } from "react";
import type { ScheduledThreadView, Workflow } from "@aomi-labs/client";
import { tokenMark } from "@/composer/capability-composer/tokens";
import {
  BellIcon,
  CodeIcon,
  FileTextIcon,
  FlowArrowIcon,
} from "@/icons/ui-icons";
import { cn } from "@/lib/cn";
import { useTraceAttribution } from "@/thread/trace-attribution";
import { traceIcon } from "@/thread/trace-icons";
import { RegistryAsset } from "./quantity";

const kinds = {
  script: CodeIcon,
  instructions: FileTextIcon,
  notify: BellIcon,
};

export function KindIcon({
  kind,
  size,
}: {
  kind?: ScheduledThreadView["action_kind"];
  size: number;
}) {
  const Kind = (kind && kinds[kind]) || FlowArrowIcon;
  return <Kind size={size} />;
}

export function MarkTile({
  children,
  className = "bg-aomi-surface-2 text-aomi-fg",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "rounded-control grid size-9 shrink-0 place-items-center",
        className,
      )}
    >
      {children}
    </span>
  );
}

/** The first package's logo, else the workflow's own token, else its kind. */
export function Mark({
  workflow,
  packages = workflow?.packages,
  kind = workflow?.kind,
}: {
  workflow?: Pick<Workflow, "kind" | "packages" | "inputs">;
  packages?: string[];
  kind?: ScheduledThreadView["action_kind"];
}) {
  const { packages: catalog } = useTraceAttribution();
  const id = packages?.[0];
  const known = !catalog?.length || catalog.some((item) => item.id === id);
  const asset = workflow?.inputs.find((i) => typeof i.asset === "string")
    ?.asset as string | undefined;
  const Package = id && known && traceIcon("package:" + id, catalog);
  const glyph = <KindIcon kind={kind} size={19} />;
  return (
    <MarkTile>
      {Package ? (
        <Package className="size-5" />
      ) : asset ? (
        <RegistryAsset asset={asset}>
          {(token) => {
            if (!token) return glyph;
            const Token = tokenMark(token.icon, token.symbol);
            return <Token className="size-5" />;
          }}
        </RegistryAsset>
      ) : (
        glyph
      )}
    </MarkTile>
  );
}
