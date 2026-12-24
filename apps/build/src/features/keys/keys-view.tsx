import { cn } from "@aomi-labs/widget";
import {
  fieldClass,
  formatDateTime,
  AomiButton,
  CopyButton,
  EmptyState,
  Notice,
  Chip,
  LoadingPane,
  useConfirmDialog,
} from "@aomi-labs/widget/controls";
import { Menu } from "@aomi-labs/widget/controls";
import { aomiButton, StatusPill } from "@aomi-labs/widget/host-composition";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";


import { UrlLink as Link } from "@/components/url-link";
import { createKey, fetchKeys, revokeKey } from "@/features/packages/client";
import { usePublisher } from "@/features/packages/hooks";
import { AccessKeys } from "@/features/keys/access-keys";
import { ListPanel } from "@/components/control-plane/list-panel";
import { PageHeader, pageFrame } from "@/components/control-plane/page";
import { Card, Cell, ListHeader, Mono, Row } from "@/features/packages/ui";

/** What a new builder key may do: publish and promote packages and agents, set package secrets. */
const CAPABILITIES = [
  "package:publish",
  "package:promote",
  "agent:publish",
  "agent:promote",
  "package:secrets",
] as const;

const KEYS = ["build", "keys"] as const;

const KINDS = [
  { id: "release", label: "Publish and promote" },
  { id: "observe", label: "Observe agents" },
] as const;
type Kind = (typeof KINDS)[number]["id"];

function NewKey() {
  const queries = useQueryClient();
  const publisher = usePublisher().data?.publisher;
  const [label, setLabel] = useState("");
  const [kind, setKind] = useState<Kind>("release");
  const create = useMutation({
    mutationFn: () =>
      createKey(
        kind === "observe"
          ? { label, capabilities: ["publisher:observe"], publisher }
          : { label, capabilities: [...CAPABILITIES] },
      ),
    onSuccess: () => queries.invalidateQueries({ queryKey: KEYS }),
  });
  if (create.data)
    return (
      <Row
        label="Copy this key now. It is not shown again."
        hint={create.data.label ?? undefined}
      >
        <code className="select-all type-address">
          {create.data.key}
        </code>
        <CopyButton value={create.data.key} label="Copy key" />
      </Row>
    );
  return (
    <form
      className="flex flex-wrap items-center gap-2 px-4 py-3"
      onSubmit={(event) => {
        event.preventDefault();
        create.mutate();
      }}
    >
      <input
        aria-label="Key name"
        placeholder="Key name, e.g. CI publish"
        className={cn(fieldClass, "w-auto flex-1")}
        value={label}
        onChange={(event) => setLabel(event.target.value)}
      />
      <Menu
        look="field"
        label="Allows"
        prefix="Allows"
        className="w-auto"
        value={kind}
        onChange={(id) => setKind(id as Kind)}
        options={KINDS}
      />
      <AomiButton
        type="submit"
        size="lg"
        busy={create.isPending}
        disabled={kind === "observe" && !publisher}
      >
        New builder key
      </AomiButton>
      {kind === "observe" ? (
        <span className="type-meta text-aomi-muted basis-full">
          Reads the health, logs, usage, transactions and statements of{" "}
          {publisher ? `${publisher}'s agents` : "your publisher's agents"}.
          It can&apos;t change anything.
        </span>
      ) : null}
      {create.error ? (
        <span role="alert" className="text-aomi-danger type-meta">
          {create.error.message}
        </span>
      ) : null}
    </form>
  );
}

export function KeysView() {
  const queries = useQueryClient();
  const { data, error, isPending, refetch } = useQuery({
    queryKey: KEYS,
    queryFn: fetchKeys,
  });
  const revoke = useMutation({
    mutationFn: revokeKey,
    onSuccess: () => queries.invalidateQueries({ queryKey: KEYS }),
  });
  const { confirm, dialog } = useConfirmDialog();
  if (isPending) return <LoadingPane label="Loading keys" className="h-full" />;
  if (error)
    return (
      <div className={pageFrame}>
        <Notice onRetry={() => void refetch()}>{error.message}</Notice>
      </div>
    );
  return (
    <div className={pageFrame}>
      <PageHeader
        title="Keys"
        description={
          <p>
            Use builder keys for the CLI and CI. To pay for your agents’ model usage, open{" "}
            <Link href="/model-keys" className="underline">Provider</Link>.{" "}
            Activation codes open private packages. Secrets a package&apos;s tools
            need are set under <Link href="/packages" className="underline">Packages</Link>.
          </p>
        }
      />
      <Card
        title="Builder keys"
        count={data.keys.length || undefined}
        help="A key may publish and promote packages and agents, and set package secrets. It can do only what its capabilities allow. Keys are not tied to an agent."
        action={
          <span className="type-meta text-aomi-muted">For the CLI and CI</span>
        }
      >
        <ListPanel
          items={data.keys}
          itemKey={(key) => String(key.id)}
          noun="builder key"
          label="Builder keys"
          header={
            <ListHeader
              title="Name"
              marked={false}
              columns={[
                { label: "Can do", width: 300 },
                { label: "Status", width: 132 },
                { width: 96 },
              ]}
            />
          }
          searchText={(key) => [key.label, key.prefix, ...key.capabilities]}
          searchFrom={9}
          empty={<EmptyState compact title="No builder keys yet" />}
          renderItem={(key) => (
            <Row
              label={key.label ?? "Unnamed key"}
              hint={
                <>
                  <Mono>{key.prefix}…</Mono> ·{" "}
                  {key.lastUsedAt
                    ? `last used ${formatDateTime(key.lastUsedAt)}`
                    : `created ${formatDateTime(key.createdAt)}`}
                </>
              }
            >
              <Cell width={300}>
                <span className="flex flex-wrap gap-1">
                  {key.capabilities.map((capability) => (
                    <Chip round key={capability}>
                      {capability === "publisher:observe" && key.publisher
                        ? `${capability} · ${key.publisher}`
                        : capability}
                    </Chip>
                  ))}
                </span>
              </Cell>
              <Cell width={132}>
                {key.revokedAt ? (
                  <StatusPill>Revoked</StatusPill>
                ) : (
                  <StatusPill tone="success" dot>
                    Active
                  </StatusPill>
                )}
              </Cell>
              <Cell width={96} end>
                {key.revokedAt ? null : (
                  <button
                    type="button"
                    className={aomiButton({ size: "sm" })}
                    disabled={revoke.isPending}
                    onClick={async () => {
                      if (
                        await confirm({
                          title: `Revoke ${key.label ?? "this key"}?`,
                          description:
                            "Anything that uses the key stops working.",
                          confirmLabel: "Revoke key",
                          tone: "danger",
                        })
                      )
                        revoke.mutate(key.id);
                    }}
                  >
                    Revoke
                  </button>
                )}
              </Cell>
            </Row>
          )}
        />
        <NewKey />
      </Card>
      <AccessKeys />
      {dialog}
    </div>
  );
}
