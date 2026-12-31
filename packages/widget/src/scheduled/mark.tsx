"use client";

import type {
  ScheduledThreadView,
  Workflow,
  WorkflowEntry,
} from "@aomi-labs/client";
import { tokenMark } from "@/composer/capability-composer/tokens";
import {
  BellIcon,
  CodeIcon,
  FileTextIcon,
  FlowArrowIcon,
} from "@/icons/ui-icons";
import { useTraceAttribution } from "@/thread/trace-attribution";
import { traceIcon } from "@/thread/trace-icons";
import { mainRun, runKind } from "./model";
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

/** The icon picked for the workflow, else its first package's logo, its own
 * token or its kind. With `run`, that run's own. */
export function Mark({
  workflow,
  run,
  kind = workflow && runKind(run ?? mainRun(workflow)),
}: {
  workflow?: Workflow;
  run?: WorkflowEntry;
  kind?: ScheduledThreadView["action_kind"];
}) {
  const { packages: catalog } = useTraceAttribution();
  const runs = run ? [run] : (workflow?.runs ?? []);
  const picked = run ? undefined : workflow?.icon;
  const id = picked?.startsWith("package:")
    ? picked.slice("package:".length)
    : runs.flatMap((run) => run.packages)[0];
  const known = !catalog?.length || catalog.some((item) => item.id === id);
  const asset = runs
    .flatMap((run) => run.inputs)
    .find((i) => typeof i.asset === "string")?.asset as string | undefined;
  const Icon =
    picked && !picked.startsWith("package:")
      ? traceIcon("glyph:" + picked)
      : id && known && traceIcon("package:" + id, catalog);
  const glyph = <KindIcon kind={kind} size={20} />;
  return (
    <span aria-hidden className="grid size-8 shrink-0 place-items-center">
      {Icon ? (
        <Icon className="size-5" />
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
