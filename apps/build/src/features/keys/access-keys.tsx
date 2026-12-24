import { cn } from "@aomi-labs/widget";
import {
  fieldClass,
  formatDateTime,
  AomiButton,
  CopyButton,
  plural,
  EmptyState,
  Notice,
  useConfirmDialog,
} from "@aomi-labs/widget/controls";
import { Menu } from "@aomi-labs/widget/controls";
import { ListPanel } from "@/components/control-plane/list-panel";
import { aomiButton, StatusPill } from "@aomi-labs/widget/host-composition";
import { useMutation, useQueries, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import {
  fetchCodes,
  issueCode,
  removeGrant,
  revokeCode,
  shortName,
  type ActivationCode,
} from "@/features/packages/client";
import { usePublisher } from "@/features/packages/hooks";
import { Card, Cell, HeaderNote, Mono, Row } from "@/features/packages/ui";

const codesKey = (name: string) => ["build", "codes", name] as const;

type Private = { id: string; label: string };

function NewCode({ packages }: { packages: Private[] }) {
  const queries = useQueryClient();
  const [id, setId] = useState(packages[0]?.id ?? "");
  const [agent, setAgent] = useState("");
  const issue = useMutation({
    mutationFn: () => issueCode(shortName(id), agent.trim() || undefined),
    onSuccess: () =>
      queries.invalidateQueries({ queryKey: codesKey(shortName(id)) }),
  });
  if (issue.data)
    return (
      <Row
        label="Copy this code now. It is not shown again."
        hint={`Opens ${issue.data.package} for ${issue.data.agent ?? "anyone who adds it"}`}
      >
        <code className="select-all type-address">
          {issue.data.code}
        </code>
        <CopyButton value={issue.data.code} label="Copy code" />
      </Row>
    );
  return (
    <form
      className="flex flex-wrap items-center gap-2 px-4 py-3"
      onSubmit={(event) => {
        event.preventDefault();
        issue.mutate();
      }}
    >
      <Menu
        look="field"
        label="Package"
        prefix="Package"
        className="flex-1"
        value={id}
        onChange={setId}
        options={packages.map((option) => ({
          id: option.id,
          label: option.label,
        }))}
      />
      <input
        aria-label="Agent"
        placeholder="For one agent (optional), e.g. alice/bot"
        className={cn(fieldClass, "w-auto flex-1")}
        value={agent}
        onChange={(event) => setAgent(event.target.value)}
      />
      <AomiButton
        type="submit"
        size="lg"
        busy={issue.isPending}
        disabled={!id}
      >
        New activation code
      </AomiButton>
      {issue.error ? (
        <span role="alert" className="text-aomi-danger type-meta">
          {issue.error.message}
        </span>
      ) : null}
    </form>
  );
}

/** One code, and under it everyone who holds the package through it. */
function Code({
  pkg,
  code,
  onRevoke,
  onRemove,
  busy,
}: {
  pkg: Private;
  code: ActivationCode;
  onRevoke: () => void;
  onRemove: (grant: number) => void;
  busy: boolean;
}) {
  const holders = code.revoked_at
    ? []
    : code.grants.filter((grant) => !grant.revoked_at);
  return (
    <div className="divide-aomi-border divide-y">
      <Row
        label={pkg.label}
        hint={
          <>
            <Mono>#{code.id}</Mono> · for {code.agent ?? "anyone who adds it"} ·
            created {formatDateTime(code.created_at)}
          </>
        }
      >
        <Cell width={120}>
          {plural(holders.length, "holder")}
        </Cell>
        <Cell width={112}>
          {code.revoked_at ? (
            <StatusPill>Revoked</StatusPill>
          ) : (
            <StatusPill tone="success" dot>
              Active
            </StatusPill>
          )}
        </Cell>
        <Cell width={96} end>
          {code.revoked_at ? null : (
            <button
              type="button"
              className={aomiButton({ size: "sm" })}
              disabled={busy}
              onClick={onRevoke}
            >
              Revoke
            </button>
          )}
        </Cell>
      </Row>
      {holders.map((grant) => (
        <Row
          key={grant.id}
          leading={<span className="w-8 shrink-0" />}
          label={
            grant.agent ? (
              <>
                Agent <Mono>{grant.agent}</Mono>
              </>
            ) : (
              <>
                Person <Mono>{grant.account?.slice(0, 8)}</Mono>
              </>
            )
          }
          hint={`Added ${formatDateTime(grant.created_at)}`}
        >
          <Cell width={96} end>
            <button
              type="button"
              className={aomiButton({ size: "sm" })}
              disabled={busy}
              onClick={() => onRemove(grant.id)}
            >
              Remove
            </button>
          </Cell>
        </Row>
      ))}
    </div>
  );
}

/**
 * Codes that open a private package: made here, given to people (who add the
 * package with Activate package in the Aomi Chat Library) or to one agent.
 */
export function AccessKeys() {
  const queries = useQueryClient();
  const { data: publisher } = usePublisher();
  const packages: Private[] = (publisher?.packages ?? [])
    .filter((pkg) => !pkg.listed)
    .map((pkg) => ({ id: pkg.id, label: pkg.display_name || pkg.id }));
  const codes = useQueries({
    queries: packages.map((pkg) => ({
      queryKey: codesKey(shortName(pkg.id)),
      queryFn: () => fetchCodes(shortName(pkg.id)),
    })),
  });
  const refresh = (pkg: Private) =>
    queries.invalidateQueries({ queryKey: codesKey(shortName(pkg.id)) });
  const revoke = useMutation({
    mutationFn: ({ pkg, id }: { pkg: Private; id: number }) =>
      revokeCode(shortName(pkg.id), id),
    onSuccess: (_, { pkg }) => refresh(pkg),
  });
  const remove = useMutation({
    mutationFn: ({ pkg, id }: { pkg: Private; id: number }) =>
      removeGrant(shortName(pkg.id), id),
    onSuccess: (_, { pkg }) => refresh(pkg),
  });
  const error = revoke.error ?? remove.error;
  const { confirm, dialog } = useConfirmDialog();
  return (
    <Card
      title="Activation codes"
      help="People add the package with Activate package in the Aomi Chat Library. Revoking a code ends it for everyone who used it."
      action={
        <HeaderNote>Codes that open a private package</HeaderNote>
      }
    >
      {packages.length === 0 ? (
        <EmptyState compact title="No private packages" description="Every package you publish is listed in the Library, so none needs a code. A package that is not listed is private: codes open it." />
      ) : (
        <>
          <ListPanel
            items={packages.flatMap((pkg, index) =>
              (codes[index]?.data?.codes ?? []).map((code) => ({ pkg, code })),
            )}
            itemKey={({ code }) => String(code.id)}
            noun="code"
            label="Codes"
            searchText={({ pkg, code }) => [
              pkg.label,
              pkg.id,
              `#${code.id}`,
              code.agent,
            ]}
            searchFrom={9}
            empty={null}
            renderItem={({ pkg, code }) => (
              <Code
                pkg={pkg}
                code={code}
                busy={revoke.isPending || remove.isPending}
                onRevoke={async () => {
                  if (
                    await confirm({
                      title: `Revoke code #${code.id}?`,
                      description: `Everyone who used it loses ${pkg.label}.`,
                      confirmLabel: "Revoke code",
                      tone: "danger",
                    })
                  )
                    revoke.mutate({ pkg, id: code.id });
                }}
                onRemove={async (id) => {
                  if (
                    await confirm({
                      title: "Remove access?",
                      description: `They lose ${pkg.label}. The code keeps working for others.`,
                      confirmLabel: "Remove access",
                      tone: "danger",
                    })
                  )
                    remove.mutate({ pkg, id });
                }}
              />
            )}
          />
          {error ? (
            <Notice className="m-3">{error.message}</Notice>
          ) : null}
          <NewCode packages={packages} />
          {dialog}
        </>
      )}
    </Card>
  );
}
