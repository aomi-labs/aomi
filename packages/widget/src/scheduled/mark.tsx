"use client";

import type { ScheduledThreadView, Workflow } from "@aomi-labs/client";
import { tokenMark } from "@/composer/capability-composer/tokens";
import {
  BellIcon,
  CodeIcon,
  FileTextIcon,
  FlowArrowIcon,
} from "@/icons/ui-icons";
import { useTraceAttribution } from "@/thread/trace-attribution";
import { traceIcon } from "@/thread/trace-icons";
import { mainRun, runKind, runPackages } from "./model";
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

/** The first package's logo, else the workflow's own token, else its kind. */
export function Mark({
  workflow,
  kind = workflow && runKind(mainRun(workflow)),
}: {
  workflow?: Workflow;
  kind?: ScheduledThreadView["action_kind"];
}) {
  const { packages: catalog } = useTraceAttribution();
  const id = workflow?.runs.flatMap(runPackages)[0];
  const known = !catalog?.length || catalog.some((item) => item.id === id);
  const asset = workflow?.runs
    .flatMap((run) => run.inputs)
    .find((i) => typeof i.asset === "string")?.asset as string | undefined;
  const Package = id && known && traceIcon("package:" + id, catalog);
  const glyph = <KindIcon kind={kind} size={20} />;
  return (
    <span aria-hidden className="grid size-8 shrink-0 place-items-center">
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
    </span>
  );
}
