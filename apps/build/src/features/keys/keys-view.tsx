import { aomiButton, StatusPill } from "@aomi-labs/widget/host-composition";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { KeyIcon } from "@aomi-labs/widget/icons";

import { UrlLink as Link } from "@/components/url-link";
import { modelKeysFetch } from "@/features/operate/client";
import {
  PROVIDERS,
  PROVIDER_LABELS,
  type ProvidersPayload,
} from "@/features/operate/providers-view";

import {
  ErrorPanel,
  LoadingPanel,
} from "@/components/control-plane/state-panels";
import { createKey, fetchKeys, revokeKey } from "@/features/packages/client";
import { usePublisher } from "@/features/packages/hooks";
import { Select } from "@/components/select";
import { AccessKeys } from "@/features/keys/access-keys";
import { ListPanel } from "@/components/control-plane/list-panel";
import { PageHeader, pageFrame } from "@/components/control-plane/page";
import {
  Card,
  Cell,
  EmptyRow,
  INPUT,
  ListHeader,
  Mono,
  NameChip,
  Row,
  formatTime,
} from "@/features/packages/ui";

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
  { value: "release", label: "Publish and promote" },
  { value: "observe", label: "Observe agents" },
] as const;
type Kind = (typeof KINDS)[number]["value"];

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
      </Row>
    );
  return (
    <form
      className="flex flex-wrap items-center gap-2 px-3.5 py-3"
      onSubmit={(event) => {
        event.preventDefault();
        create.mutate();
      }}
    >
      <input
        aria-label="Key name"
        placeholder="Key name, e.g. CI publish"
        className={INPUT}
        value={label}
        onChange={(event) => setLabel(event.target.value)}
      />
      <Select
        label="Allows"
        value={kind}
        onChange={setKind}
        options={[...KINDS]}
      />
      <button
        type="submit"
        className={aomiButton({ size: "sm" })}
        disabled={create.isPending || (kind === "observe" && !publisher)}
      >
        New builder key
      </button>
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

/** The builder's model keys per provider; they are added and changed on Providers. */
function ModelKeys() {
  const { data } = useQuery({
    queryKey: ["build", "model-keys"],
    queryFn: () => modelKeysFetch<ProvidersPayload>(),
  });
  return (
    <Card
      title="Model keys"
      help="With no model key, people pay from their own Aomi balance."
      action={
        <span className="type-meta text-aomi-muted">
          Pay the model cost for people using your agents
        </span>
      }
    >
      {PROVIDERS.map((provider) => {
        const key = data?.keys?.find((row) => row.provider === provider);
        return (
          <Row
            key={provider}
            leading={
              <span className="bg-aomi-surface-2 text-aomi-muted rounded-control flex size-8 shrink-0 items-center justify-center">
                <KeyIcon className="size-4" aria-hidden />
              </span>
            }
            label={
              key?.label
                ? `${PROVIDER_LABELS[provider]} · ${key.label}`
                : PROVIDER_LABELS[provider]
            }
            hint={key ? <Mono>{key.keyPrefix}…</Mono> : "No key"}
          >
            <Cell width={132}>
              {key ? (
                <StatusPill tone="success" dot>
                  Active
                </StatusPill>
              ) : (
                <StatusPill>Not set</StatusPill>
              )}
            </Cell>
            <Cell width={96} end>
              <Link href="/providers" className={aomiButton({ size: "sm" })}>
                {key ? "Manage" : "Add key"}
              </Link>
            </Cell>
          </Row>
        );
      })}
    </Card>
  );
}

/** Model keys, builder keys (CLI and CI), and access keys for private packages. */
export function KeysView() {
  const queries = useQueryClient();
  const { data, error, isPending } = useQuery({
    queryKey: KEYS,
    queryFn: fetchKeys,
  });
  const revoke = useMutation({
    mutationFn: revokeKey,
    onSuccess: () => queries.invalidateQueries({ queryKey: KEYS }),
  });
  if (isPending) return <LoadingPanel label="Loading keys…" />;
  if (error) return <ErrorPanel message={error.message} />;
  return (
    <div className={pageFrame}>
      <PageHeader
        title="Keys"
        description={
          <p>
            Model keys pay for the model. Builder keys are for the CLI and CI.
            Access keys open private packages. Secrets a package&apos;s tools
            need are set on the package.
          </p>
        }
      />
      <ModelKeys />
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
          empty={<EmptyRow>No builder keys yet</EmptyRow>}
          renderItem={(key) => (
            <Row
              label={key.label ?? "Unnamed key"}
              hint={
                <>
                  <Mono>{key.prefix}…</Mono> ·{" "}
                  {key.lastUsedAt
                    ? `last used ${formatTime(key.lastUsedAt)}`
                    : `created ${formatTime(key.createdAt)}`}
                </>
              }
            >
              <Cell width={300}>
                <span className="flex flex-wrap gap-1">
                  {key.capabilities.map((capability) => (
                    <NameChip key={capability}>
                      {capability === "publisher:observe" && key.publisher
                        ? `${capability} · ${key.publisher}`
                        : capability}
                    </NameChip>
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
                    onClick={() => revoke.mutate(key.id)}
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
    </div>
  );
}
