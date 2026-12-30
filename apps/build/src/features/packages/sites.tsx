import { useState } from "react";
import {
  AomiButton,
  ConfirmDialog,
  fieldClass,
  Notice,
} from "@aomi-labs/widget/controls";
import { cn } from "@aomi-labs/widget";

import type { Agent } from "./client";
import { useSites } from "./hooks";
import { Dim, Field, Mono } from "./ui";

/**
 * Where an agent may be embedded: the sites its aomi.yaml names and those
 * added here, which need no release. A public agent runs on any site.
 */
export function SitesField({ agent, name }: { agent: Agent; name: string }) {
  const save = useSites(name);
  const [draft, setDraft] = useState<string | null>(null);
  const config = agent.live?.manifest;
  const own = agent.agent.sites ?? [];
  if (!config) return null;
  if (config.audience === "public") return <Field label="Sites">Any site</Field>;
  const all = [...new Set([...config.allowed_origins, ...own])];
  return (
    <>
      <Field label="Sites">
        <span>
          {all.length
            ? all.map((site) => site.replace(/^https:\/\//, "")).join(", ")
            : "Only Aomi"}
        </span>
        <AomiButton
          size="sm"
          variant="ghost"
          className="-mr-2"
          onClick={() => {
            save.reset();
            setDraft(own.join("\n"));
          }}
        >
          Edit
        </AomiButton>
      </Field>
      <ConfirmDialog
        open={draft !== null}
        onOpenChange={(open) => !open && setDraft(null)}
        title="Sites"
        description="Sites that may embed this agent. Changes work at once, with no release."
        confirmLabel="Save"
        closeOnConfirm={false}
        busy={save.isPending}
        onConfirm={() =>
          save.mutate(
            (draft ?? "").split(/[\s,]+/).filter(Boolean),
            { onSuccess: () => setDraft(null) },
          )
        }
      >
        <div className="flex flex-col gap-2">
          <textarea
            aria-label="Sites, one per line"
            rows={4}
            spellCheck={false}
            placeholder="https://example.com"
            className={cn(fieldClass, "h-auto w-full resize-y py-2 font-mono")}
            value={draft ?? ""}
            onChange={(event) => setDraft(event.target.value)}
          />
          {config.allowed_origins.length ? (
            <Dim>
              Also in aomi.yaml: <Mono>{config.allowed_origins.join(", ")}</Mono>
            </Dim>
          ) : null}
          {save.error ? <Notice>{save.error.message}</Notice> : null}
        </div>
      </ConfirmDialog>
    </>
  );
}
