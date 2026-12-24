import { cn } from "@aomi-labs/widget";
import {
  SectionTabs,
  fieldClass,
  formatDateTime,
  shortDigest,
  AomiButton,
  EmptyState,
  LoadingPane,
  Notice,
} from "@aomi-labs/widget/controls";
import { publishCommand } from "./commands";
import { buildDescription, packageVersion } from "@aomi-labs/internal/release-format";
import {
  aomiButton,
  SectionHeader,
  PackageTile,
  StatusPill,
  VerificationMark,
  type StatusTone,
} from "@aomi-labs/widget/host-composition";
import {
  ArrowSquareOutIcon,
  GithubLogoIcon,
  MagicWandIcon,
  TagIcon,
} from "@aomi-labs/widget/icons";
import { useState } from "react";

import { PageHeader, pageFrame } from "@/components/control-plane/page";


import { releaseLabel, shortName, type Package } from "./client";
import { Chains } from "./chains";
import { usePackageCatalog, useListing, usePackage, useSecret } from "./hooks";
import { IconCard } from "./icon-card";
import { ReleaseHistory } from "./release-history";
import {
  Card,
  Cell,
  Columns,
  Field,
  Mono,
  Row,
  packageKind,
  repoUrl,
} from "./ui";

type Slot = Package["slots"][number];

const SLOT_STATUS: Record<Slot["status"], { label: string; tone: StatusTone }> = {
  set: { label: "Set", tone: "success" },
  missing: { label: "Missing", tone: "warning" },
  users_add_their_own: { label: "Users add their own", tone: "neutral" },
};

/** One builder slot: Set or Missing, never its value. Replace or Add value types a new one. */
function SecretRow({ name, slot }: { name: string; slot: Slot }) {
  const secret = useSecret(name);
  const [value, setValue] = useState<string | null>(null);
  const status = SLOT_STATUS[slot.status];
  const builder = slot.owner === "builder";
  const save = () => {
    if (!value?.trim()) return;
    secret.mutate(
      { slot: slot.name, value },
      { onSuccess: () => setValue(null) },
    );
  };
  return (
    <div>
      <Row
        label={<Mono>{slot.name}</Mono>}
        hint={`${slot.description}${slot.required ? " · required" : ""}`}
      >
        <Cell width={104}>
          <span className="type-meta text-aomi-muted">
            {builder ? "Builder key" : "Each user"}
          </span>
        </Cell>
        <Cell width={132}>
          <StatusPill tone={status.tone}>{status.label}</StatusPill>
        </Cell>
        <Cell width={96} end>
          {builder && value == null ? (
            <button
              type="button"
              className={aomiButton({ size: "sm" })}
              onClick={() => setValue("")}
            >
              {slot.status === "set" ? "Replace" : "Add value"}
            </button>
          ) : null}
        </Cell>
      </Row>
      {value != null ? (
        <form
          className="flex flex-wrap items-center gap-2 px-4 pb-3"
          onSubmit={(event) => {
            event.preventDefault();
            save();
          }}
        >
          <input
            type="password"
            autoComplete="off"
            aria-label={`New value for ${slot.name}`}
            className={cn(fieldClass, "w-auto flex-1 font-mono")}
            value={value}
            onChange={(event) => setValue(event.target.value)}
          />
          <AomiButton
            type="submit"
            size="lg"
            busy={secret.isPending}
            disabled={!value.trim()}
          >
            Save
          </AomiButton>
          <button
            type="button"
            className={aomiButton({ size: "lg" })}
            onClick={() => setValue(null)}
          >
            Cancel
          </button>
          {secret.error ? (
            <span role="alert" className="text-aomi-danger type-meta">
              {secret.error.message}
            </span>
          ) : null}
        </form>
      ) : null}
    </div>
  );
}

const TABS = ["Overview", "Skills", "Tools", "Guards", "Secrets", "Releases"] as const;
type Tab = (typeof TABS)[number];

/** The repo, manifest path, commit and live release, one line under the title. */
function ReleaseStrip({ live }: { live: NonNullable<Package["live"]> }) {
  const dot = <span className="text-aomi-muted-soft">·</span>;
  return (
    <div className="border-aomi-border bg-aomi-surface rounded-card flex flex-wrap items-center gap-x-2 gap-y-1 border px-4 py-2.5 type-meta">
      <span className="w-full">{packageVersion(live, live.release)} · {buildDescription(live)}</span>
      <GithubLogoIcon className="text-aomi-muted size-4 shrink-0" aria-hidden />
      {live.source_repo ? (
        <span className="font-medium">{live.source_repo}</span>
      ) : (
        <span className="text-aomi-muted">no source recorded</span>
      )}
      {dot}
      <Mono>aomi.yaml</Mono>
      {live.commit ? (
        <>
          {dot}
          <span className="text-aomi-muted">
            commit <Mono>{shortDigest(live.commit)}</Mono>
          </span>
        </>
      ) : null}
      {dot}
      <span className="text-aomi-muted">
        Release{" "}
        <span className="text-aomi-fg">
          <Mono>{releaseLabel({ number: live.release, digest: live.digest })}</Mono>
        </span>{" "}
        · Uploaded {formatDateTime(live.created_at)}
      </span>
      {live.source_repo ? (
        <a
          href={`${repoUrl(live.source_repo)}/blob/${live.commit ?? "HEAD"}/aomi.yaml`}
          target="_blank"
          rel="noreferrer"
          className="text-aomi-muted hover:text-aomi-fg ml-auto flex items-center gap-1"
        >
          View on GitHub
          <ArrowSquareOutIcon className="size-3" aria-hidden />
        </a>
      ) : null}
    </div>
  );
}

function SkillsCard({ live }: { live: NonNullable<Package["live"]> }) {
  return (
    <Card
      title="Skills"
      count={live.skills.length}
      origin="repo"
      footer="Opening any skill loads this package's tools. A skill does not list tools of its own."
    >
      {live.skills.length === 0 ? <EmptyState compact title="No skills" /> : null}
      {live.skills.map((skill) => (
        <Row
          key={skill.id}
          leading={
            <span className="bg-aomi-surface-2 text-aomi-muted rounded-control flex size-8 shrink-0 items-center justify-center">
              <MagicWandIcon className="size-4" aria-hidden />
            </span>
          }
          label={<Mono>{skill.id}</Mono>}
          hint={skill.description}
        />
      ))}
    </Card>
  );
}

function ToolsCard({ live }: { live: NonNullable<Package["live"]> }) {
  return (
    <Card title="Tools" count={live.tools.length} origin="repo">
      {live.tools.length === 0 ? (
        <EmptyState compact title="No tools" />
      ) : (
        <div className="type-eyebrow text-aomi-muted bg-aomi-surface flex gap-3 px-4 py-2.5">
          <span className="flex-1">Tool</span>
          <span className="w-[160px] shrink-0">Audience</span>
        </div>
      )}
      {live.tools.map((tool) => (
        <div key={tool.name} className="flex min-h-11 items-center gap-3 px-4 py-2.5">
          <span className="min-w-0 flex-1">
            <span className="block truncate font-mono type-meta">{tool.name}</span>
            {tool.description ? (
              <span className="type-meta text-aomi-muted block truncate">
                {tool.description}
              </span>
            ) : null}
          </span>
          <Cell width={160}>
            <StatusPill tone={tool.audience === "model" ? "neutral" : "accent"}>
              {tool.audience}
            </StatusPill>
          </Cell>
        </div>
      ))}
    </Card>
  );
}

function GuardsCards({ live }: { live: NonNullable<Package["live"]> }) {
  return (
    <>
      <Card title="Guards" origin="repo">
        <Field label="Transaction guards">{live.guards ? "Declared" : "None"}</Field>
        <Field
          label="Aomi checks"
          hint="Simulation, balance changes and approvals on every transaction"
        >
          Always on
        </Field>
      </Card>
      <Card
        title="Can reach"
        count={live.envelope.hosts.length}
        origin="repo"
        footer="The package's code can call only these hosts. Anything else is blocked."
      >
        {live.envelope.hosts.length === 0 ? (
          <EmptyState compact title="No hosts" />
        ) : (
          live.envelope.hosts.map((host) => (
            <Row key={host} label={<Mono>{host}</Mono>} />
          ))
        )}
      </Card>
    </>
  );
}

function SecretsCard({ data, name }: { data: Package; name: string }) {
  return (
    <Card
      title="Secrets"
      count={data.slots.length}
      origin="build"
      footer="The repo lists which secrets the package needs. Values are typed here and never shown again."
    >
      {data.slots.length === 0 ? (
        <EmptyState compact title={data.live ? "No secrets declared" : "Promote a release to inspect its secret requirements."} />
      ) : (
        data.slots.map((slot) => (
          <SecretRow key={slot.name} name={name} slot={slot} />
        ))
      )}
    </Card>
  );
}

export function PackageDetailView({ name }: { name: string }) {
  const { data, error, isPending, refetch } = usePackage(name);
  const catalog = usePackageCatalog();
  const listing = useListing(name);
  const [tab, setTab] = useState<Tab>("Overview");
  if (isPending) return <LoadingPane label="Loading package" className="h-full" />;
  if (error)
    return (
      <div className={pageFrame}>
        <Notice onRetry={() => void refetch()}>{error.message}</Notice>
      </div>
    );
  const { live } = data;
  const chains = live?.chains ?? catalog.data?.get(data.package.id)?.chains;
  const publisher = data.package.id.slice(0, data.package.id.indexOf("/"));
  const count: Partial<Record<Tab, number>> = live
    ? { Skills: live.skills.length, Tools: live.tools.length }
    : {};
  return (
    <div className={pageFrame}>
      <PageHeader
        leading={<PackageTile id={data.package.id} iconUrl={data.package.icon_url} size="detail" />}
        title={shortName(data.package.id)}
        badges={
          <>
            {data.verified || live ? (
              <VerificationMark verified={data.verified} />
            ) : null}
            {live ? (
              <StatusPill tone="success" dot>
                Live
              </StatusPill>
            ) : (
              <StatusPill>No release live</StatusPill>
            )}
            {chains?.length ? <Chains chains={chains} /> : null}
            {live ? <StatusPill>{packageKind(live.tools.length)}</StatusPill> : null}
          </>
        }
        description={
          <p>
            {data.package.description}
            {data.package.description ? " " : ""}Published by {publisher}.
          </p>
        }
        actions={
          <button
            type="button"
            className={aomiButton({ variant: "primary" })}
            onClick={() => setTab("Releases")}
          >
            <TagIcon />
            Releases
          </button>
        }
      />
      {live ? (
        <ReleaseStrip live={live} />
      ) : (
        <Notice tone="neutral">
          No release is live. Check Releases for an upload to promote. If none is available, run{" "}
          <code className="font-mono break-all">{publishCommand("package", name)}</code> and
          promote it under Releases.
        </Notice>
      )}
      <div className="border-aomi-border border-b">
        <SectionTabs
          label="Package sections"
          items={TABS}
          value={tab}
          onChange={setTab}
          counts={count}
        />
      </div>
      {tab === "Overview" ? (
        <Columns
          main={
            live ? (
              <>
                <SkillsCard live={live} />
                <ToolsCard live={live} />
              </>
            ) : (
              <SecretsCard data={data} name={name} />
            )
          }
          side={
            <>
              {live ? (
                <>
                  <Card title="Status">
                    <Field label="Release">
                      <Mono>
                        {releaseLabel({ number: live.release, digest: live.digest })}
                      </Mono>
                    </Field>
                    {live.engine && <Field label="Engine"><Mono>{live.engine}</Mono></Field>}
                    <Field label="Uploaded">{formatDateTime(live.created_at)}</Field>
                    <Field label="Runs in">Sandbox</Field>
                  </Card>
                  <Notice tone="neutral">One file runs on every host. Built for the sandbox.</Notice>
                </>
              ) : null}
              <IconCard id={data.package.id} iconUrl={data.package.icon_url} />
              <section className="flex flex-col gap-2">
                <SectionHeader as="h2" size="page" title="Access" />
                <div className="border-aomi-border bg-aomi-raised rounded-card type-meta flex flex-col items-start gap-2 border px-4 py-3">
                  <span>
                    {data.package.listing === "delisted"
                      ? "Removed by Aomi"
                      : data.package.listed
                        ? live ? "Listed in the Library" : "Listing enabled · awaiting a live release"
                        : "Unlisted"}
                  </span>
                  {data.package.delisted && (
                    <span>{data.package.delisted.reason}</span>
                  )}
                  <button
                    type="button"
                    className={aomiButton({ size: "sm" })}
                    disabled={
                      listing.isPending || data.package.listing === "delisted"
                    }
                    onClick={() => listing.mutate(!data.package.listed)}
                  >
                    {data.package.listed ? "Unlist" : "List publicly"}
                  </button>
                  {listing.error && <Notice>{listing.error.message}</Notice>}
                  {data.package.active ? null : (
                    <StatusPill tone="warning">Off</StatusPill>
                  )}
                </div>
              </section>
            </>
          }
        />
      ) : null}
      {!live && (tab === "Skills" || tab === "Tools" || tab === "Guards") && (
        <Card title={tab} origin="repo">
          <EmptyState
            compact
            title={`Promote a release to inspect its ${tab.toLowerCase()}`}
            action={
              <AomiButton size="sm" onClick={() => setTab("Releases")}>
                View releases
              </AomiButton>
            }
          />
        </Card>
      )}
      {tab === "Skills" && live ? <SkillsCard live={live} /> : null}
      {tab === "Tools" && live ? <ToolsCard live={live} /> : null}
      {tab === "Guards" && live ? <GuardsCards live={live} /> : null}
      {tab === "Secrets" ? <SecretsCard data={data} name={name} /> : null}
      {tab === "Releases" ? <ReleaseHistory kind="package" name={name} /> : null}
    </div>
  );
}
