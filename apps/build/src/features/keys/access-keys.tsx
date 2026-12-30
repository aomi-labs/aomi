import { cn } from "@aomi-labs/widget";
import {
  AomiButton,
  EmptyState,
  fieldClass,
  Fold,
  formatDateTime,
  Menu,
  Notice,
  plural,
  useConfirmDialog,
} from "@aomi-labs/widget/controls";
import { PackageMark, PackageTile } from "@aomi-labs/widget/host-composition";
import { PlusIcon, UserIcon } from "@aomi-labs/widget/icons";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { ListPanel } from "@/components/control-plane/list-panel";
import { OneTime, StatusAndRevoke } from "@/features/keys/parts";
import {
  issueCode,
  removeGrant,
  revokeCode,
  shortName,
  type ActivationCode,
} from "@/features/packages/client";
import { keys, useCodes, usePublisher } from "@/features/packages/hooks";
import {
  AgentMark,
  Card,
  Cell,
  ListHeader,
  Mono,
  Row,
} from "@/features/packages/ui";

type Private = { id: string; label: string; iconUrl: string | null };

function NewCode({
  packages,
  onDone,
}: {
  packages: Private[];
  onDone: () => void;
}) {
  const queries = useQueryClient();
  const [id, setId] = useState(packages[0]?.id ?? "");
  const [agent, setAgent] = useState("");
  const issue = useMutation({
    mutationFn: () => issueCode(shortName(id), agent.trim() || undefined),
    onSuccess: () =>
      queries.invalidateQueries({ queryKey: keys.codes(shortName(id)) }),
  });
  if (issue.data)
    return (
      <OneTime
        what="code"
        note={`Opens ${issue.data.package} for ${issue.data.agent ?? "anyone who adds it"}`}
        value={issue.data.code}
        onDone={onDone}
      />
    );
  return (
    <form
      className="flex flex-wrap items-center gap-2 px-4 py-3.5"
      onSubmit={(event) => {
        event.preventDefault();
        issue.mutate();
      }}
    >
      <Menu
        look="field"
        label="Package"
        className="w-auto min-w-[180px] flex-1"
        value={id}
        onChange={setId}
        options={packages.map((pkg) => ({
          id: pkg.id,
          label: pkg.label,
          leading: <PackageMark id={pkg.id} iconUrl={pkg.iconUrl} />,
        }))}
      />
      <input
        aria-label="Agent"
        placeholder="Only for one agent, e.g. alice/bot"
        className={cn(fieldClass, "w-auto min-w-[200px] flex-1")}
        value={agent}
        onChange={(event) => setAgent(event.target.value)}
      />
      <AomiButton
        type="submit"
        variant="primary"
        size="lg"
        busy={issue.isPending}
        disabled={!id}
      >
        Create code
      </AomiButton>
      <AomiButton variant="ghost" size="lg" onClick={onDone}>
        Cancel
      </AomiButton>
      {issue.error ? (
        <span role="alert" className="text-aomi-danger type-meta basis-full">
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
  const who = code.agent ? (
    <>
      Agent <Mono>{code.agent}</Mono>
    </>
  ) : (
    "Anyone with the code"
  );
  const used = code.revoked_at
    ? null
    : holders.length
      ? plural(holders.length, "holder")
      : "Nobody has used it yet";
  return (
    <div className="divide-aomi-border divide-y">
      <Row
        leading={<PackageTile id={pkg.id} iconUrl={pkg.iconUrl} />}
        label={pkg.label}
        hint={
          <>
            Code #{code.id}
            {/* The columns a narrow page has no room for. */}
            <span className="block whitespace-normal @3xl:hidden">
              {who}
              {used ? ` · ${used}` : null}
            </span>
          </>
        }
      >
        <Cell width={250}>
          <span className="type-meta min-w-0">
            <span className="block truncate">{who}</span>
            {used ? (
              <span className="text-aomi-muted block">{used}</span>
            ) : null}
          </span>
        </Cell>
        <Cell width={130}>
          <span className="type-meta text-aomi-muted">
            {formatDateTime(code.created_at)}
          </span>
        </Cell>
        <StatusAndRevoke
          revoked={code.revoked_at !== null}
          busy={busy}
          onRevoke={onRevoke}
        />
      </Row>
      {holders.map((grant) => (
        <Row
          key={grant.id}
          leading={
            <span className="flex w-8 shrink-0 justify-end">
              {grant.agent ? (
                <AgentMark id={grant.agent} size={16} />
              ) : (
                <UserIcon className="text-aomi-muted size-4" aria-hidden />
              )}
            </span>
          }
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
          <Cell width={74} end>
            <AomiButton
              size="sm"
              disabled={busy}
              onClick={() => onRemove(grant.id)}
            >
              Remove
            </AomiButton>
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
  const [creating, setCreating] = useState(false);
  const { data: publisher } = usePublisher();
  const packages: Private[] = (publisher?.packages ?? [])
    .filter((pkg) => !pkg.listed)
    .map((pkg) => ({
      id: pkg.id,
      label: pkg.display_name || pkg.id,
      iconUrl: pkg.icon_url,
    }));
  const codes = useCodes(packages.map((pkg) => pkg.id));
  const items = packages.flatMap((pkg, index) =>
    (codes[index] ?? []).map((code) => ({ pkg, code })),
  );
  const refresh = (pkg: Private) =>
    queries.invalidateQueries({ queryKey: keys.codes(shortName(pkg.id)) });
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
      title="For private packages"
      count={items.length || undefined}
      help="A code lets someone add a private package in Chat’s Library. Revoking it ends it for everyone who used it."
      action={
        packages.length ? (
          <AomiButton
            size="sm"
            aria-expanded={creating}
            onClick={() => setCreating(true)}
          >
            <PlusIcon aria-hidden />
            New code
          </AomiButton>
        ) : null
      }
    >
      <Fold open={creating} clip="">
        <NewCode packages={packages} onDone={() => setCreating(false)} />
      </Fold>
      {error ? <Notice className="m-3">{error.message}</Notice> : null}
      {packages.length === 0 ? (
        <EmptyState
          compact
          title="No private packages"
          description="Only unlisted packages need codes"
        />
      ) : (
        <ListPanel
          items={items}
          itemKey={({ code }) => String(code.id)}
          noun="code"
          label="Codes"
          header={
            <ListHeader
              title="Package"
              columns={[
                { label: "Who can use it", width: 250 },
                { label: "Created", width: 130 },
                { label: "Status", width: 90 },
                { width: 74 },
              ]}
            />
          }
          searchText={({ pkg, code }) => [
            pkg.label,
            pkg.id,
            `#${code.id}`,
            code.agent,
          ]}
          empty={
            codes.every(Boolean) && !creating ? (
              <EmptyState compact title="No codes yet" />
            ) : null
          }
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
      )}
      {dialog}
    </Card>
  );
}
