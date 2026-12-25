import { cn } from "@aomi-labs/widget";
import {
  AomiButton,
  EmptyState,
  fieldClass,
  Fold,
  formatDate,
  formatDateTime,
  Menu,
  Notice,
  useConfirmDialog,
} from "@aomi-labs/widget/controls";
import {
  CubeIcon,
  EyeIcon,
  PlanetIcon,
  PlusIcon,
  TerminalIcon,
} from "@aomi-labs/widget/icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { ListPanel } from "@/components/control-plane/list-panel";
import {
  LoadingPage,
  PageHeader,
  pageFrame,
} from "@/components/control-plane/page";
import { AccessKeys } from "@/features/keys/access-keys";
import { OneTime, StatusAndRevoke } from "@/features/keys/parts";
import { createKey, fetchKeys, revokeKey } from "@/features/packages/client";
import { usePublisher } from "@/features/packages/hooks";
import type { BuilderKey } from "@/features/packages/types";
import {
  Card,
  Cell,
  ListHeader,
  Mono,
  Row,
  Tile,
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
  { id: "release", label: "Publish and promote" },
  { id: "observe", label: "Observe agents" },
] as const;
type Kind = (typeof KINDS)[number]["id"];

const SUBJECTS = [
  { prefix: "package:", name: "Packages", Icon: CubeIcon },
  { prefix: "agent:", name: "Agents", Icon: PlanetIcon },
  { prefix: "publisher:", name: "Agents", Icon: EyeIcon },
] as const;

/** A key's capabilities as one line per subject: "Packages  publish, promote". */
export function canDo(key: Pick<BuilderKey, "capabilities" | "publisher">) {
  return SUBJECTS.flatMap(({ prefix, name, Icon }) => {
    const verbs = key.capabilities
      .filter((capability) => capability.startsWith(prefix))
      .map((capability) => capability.slice(prefix.length))
      .map((verb) =>
        verb === "secrets"
          ? "set secrets"
          : verb === "observe"
            ? ["read only", key.publisher].filter(Boolean).join(" · ")
            : verb,
      );
    return verbs.length ? [{ name, Icon, verbs: verbs.join(", ") }] : [];
  });
}

function NewKey({ onDone }: { onDone: () => void }) {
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
      <OneTime
        what="key"
        note={create.data.label ?? undefined}
        value={create.data.key}
        onDone={onDone}
      />
    );
  return (
    <form
      className="flex flex-wrap items-center gap-2 px-4 py-3.5"
      onSubmit={(event) => {
        event.preventDefault();
        create.mutate();
      }}
    >
      <input
        aria-label="Key name"
        placeholder="Name, e.g. CI publish"
        autoFocus
        className={cn(fieldClass, "w-auto min-w-[200px] flex-1")}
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
        variant="primary"
        size="lg"
        busy={create.isPending}
        disabled={kind === "observe" && !publisher}
      >
        Create key
      </AomiButton>
      <AomiButton variant="ghost" size="lg" onClick={onDone}>
        Cancel
      </AomiButton>
      {kind === "observe" ? (
        <span className="type-meta text-aomi-muted basis-full">
          Reads the health, logs, usage, transactions and statements of{" "}
          {publisher ? `${publisher}'s agents` : "your publisher's agents"}. It
          can&apos;t change anything.
        </span>
      ) : null}
      {create.error ? (
        <span role="alert" className="text-aomi-danger type-meta basis-full">
          {create.error.message}
        </span>
      ) : null}
    </form>
  );
}

export function KeysView() {
  const queries = useQueryClient();
  const [creating, setCreating] = useState(false);
  const { data, error, isPending, refetch } = useQuery({
    queryKey: KEYS,
    queryFn: fetchKeys,
  });
  const revoke = useMutation({
    mutationFn: revokeKey,
    onSuccess: () => queries.invalidateQueries({ queryKey: KEYS }),
  });
  const { confirm, dialog } = useConfirmDialog();
  if (isPending) return <LoadingPage label="Loading keys" />;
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
        actions={
          <AomiButton
            variant="primary"
            aria-expanded={creating}
            onClick={() => setCreating(true)}
          >
            <PlusIcon aria-hidden />
            New key
          </AomiButton>
        }
      />
      <Card
        title="For the CLI and CI"
        count={data.keys.length || undefined}
        help="These keys publish for you. Keys that pay for a model are under Models, and a package’s own secrets are on its page."
      >
        <Fold open={creating} clip="">
          <NewKey onDone={() => setCreating(false)} />
        </Fold>
        {revoke.error ? (
          <Notice className="m-3">{revoke.error.message}</Notice>
        ) : null}
        <ListPanel
          items={data.keys}
          itemKey={(key) => String(key.id)}
          noun="key"
          label="Builder keys"
          header={
            <ListHeader
              title="Key"
              columns={[
                { label: "Can do", width: 250 },
                { label: "Last used", width: 130 },
                { label: "Status", width: 90 },
                { width: 74 },
              ]}
            />
          }
          searchText={(key) => [key.label, key.prefix, ...key.capabilities]}
          empty={creating ? null : <EmptyState compact title="No keys yet" />}
          renderItem={(key) => {
            const can = canDo(key);
            const used = key.lastUsedAt
              ? formatDateTime(key.lastUsedAt)
              : "Not used yet";
            return (
              <Row
                leading={
                  <Tile>
                    <TerminalIcon />
                  </Tile>
                }
                label={key.label ?? "Unnamed key"}
                hint={
                  <>
                    <Mono>{key.prefix}…</Mono>
                    {/* The columns a narrow page has no room for. */}
                    <span className="block whitespace-normal @3xl:hidden">
                      {can.map(({ name }) => name).join(" and ")} · {used}
                    </span>
                  </>
                }
              >
                <Cell width={250}>
                  <span className="flex min-w-0 flex-col gap-1">
                    {can.map(({ name, Icon, verbs }) => (
                      <span
                        key={name + verbs}
                        className="type-meta flex items-center gap-1.5"
                      >
                        <Icon className="size-3.5 shrink-0" aria-hidden />
                        {name}
                        <span className="text-aomi-muted truncate">
                          {verbs}
                        </span>
                      </span>
                    ))}
                  </span>
                </Cell>
                <Cell width={130}>
                  <span className="type-meta text-aomi-muted">
                    {used}
                    {key.lastUsedAt ? null : (
                      <span className="block">
                        Created {formatDate(key.createdAt)}
                      </span>
                    )}
                  </span>
                </Cell>
                <StatusAndRevoke
                  revoked={key.revokedAt !== null}
                  busy={revoke.isPending}
                  onRevoke={async () => {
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
                />
              </Row>
            );
          }}
        />
      </Card>
      <AccessKeys />
      {dialog}
    </div>
  );
}
