import { cn } from "@aomi-labs/widget";
import {
  AomiButton,
  EmptyState,
  fieldClass,
  formatDateTime,
  formatMs,
  Notice,
  PageBar,
  plural,
  SectionTabs,
  Switch,
} from "@aomi-labs/widget/controls";
import {
  buildDescription,
  packageVersion,
} from "@aomi-labs/internal/release-format";
import {
  aomiButton,
  PackageTile,
  StatusPill,
  VerificationMark,
  type StatusTone,
} from "@aomi-labs/widget/host-composition";
import {
  ArrowSquareOutIcon,
  GithubLogoIcon,
  GlobeIcon,
  KeyIcon,
  MagicWandIcon,
  PlusIcon,
  RocketIcon,
  UserIcon,
  WrenchIcon,
} from "@aomi-labs/widget/icons";
import { useState, type ReactNode } from "react";

import {
  LoadingPage,
  PageHeader,
  pageFrame,
} from "@/components/control-plane/page";
import { UrlLink as Link } from "@/components/url-link";

import { ArchiveButton, ArchivedNotice } from "./archive";
import { Chains } from "./chains";
import { releaseLabel, shortName, type Package } from "./client";
import { publishCommand } from "./commands";
import {
  useListing,
  usePackage,
  usePackageCatalog,
  usePublisher,
  useReleases,
  usePromote,
  useSecret,
} from "./hooks";
import { IconCard } from "./icon-card";
import { ReleaseHistory } from "./release-history";
import { TokensCard } from "./tokens-card";
import { TryPackage } from "@/features/try/try-chat";
import {
  AgentMark,
  Card,
  Cell,
  Columns,
  Dim,
  Field,
  manifestUrl,
  Mono,
  More,
  packageKind,
  repoUrl,
  Row,
  Source,
  Tile,
} from "./ui";
import { callsLabel } from "./usage-view";

type Live = NonNullable<Package["live"]>;
type Slot = Package["slots"][number];

const SLOT_STATUS: Record<Slot["status"], { label: string; tone: StatusTone }> =
  {
    set: { label: "Set", tone: "success" },
    missing: { label: "Missing", tone: "warning" },
    users_add_their_own: { label: "People add it", tone: "neutral" },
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
        leading={
          <Tile>
            <KeyIcon />
          </Tile>
        }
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
          className="flex flex-wrap items-center gap-2 pr-4 pb-3 pl-15"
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

const TABS = [
  "Overview",
  "Try it",
  "Skills",
  "Tools",
  "Guards",
  "Secrets",
  "Releases",
] as const;
type Tab = (typeof TABS)[number];

const Fact = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="min-w-0">
    <dt className="type-meta text-aomi-muted">{label}</dt>
    <dd className="type-control mt-1 flex min-h-5 min-w-0 flex-wrap items-center gap-x-2">
      {children}
    </dd>
  </div>
);

/** The package as people meet it, next to what is live. */
function LiveCard({ data, live }: { data: Package; live: Live }) {
  const { id, display_name, description, icon_url } = data.package;
  return (
    <section
      aria-label="Live release"
      className="border-aomi-border bg-aomi-raised rounded-card grid overflow-hidden border @3xl:grid-cols-[380px_minmax(0,1fr)]"
    >
      <div className="bg-aomi-well border-aomi-border flex flex-col justify-center gap-2.5 p-5 @max-3xl:border-b @3xl:border-r">
        <div className="border-aomi-border bg-aomi-raised rounded-card shadow-lift border p-4">
          <div className="flex items-start justify-between">
            <PackageTile id={id} iconUrl={icon_url} size="detail" />
            {/* The Library's own button, drawn. Nothing to press here. */}
            <span
              aria-hidden
              className={cn(
                aomiButton({ variant: "primary", size: "sm" }),
                "pointer-events-none",
              )}
            >
              <PlusIcon />
              Add
            </span>
          </div>
          <p className="type-section mt-3">{display_name}</p>
          <p className="type-meta text-aomi-muted mt-0.5">{description}</p>
          <div className="type-meta text-aomi-muted mt-3 flex flex-wrap items-center gap-1.5">
            {live.chains?.length ? (
              <Chains chains={live.chains} compact />
            ) : null}
            by {id.split("/")[0]}
          </div>
        </div>
        <p className="type-meta text-aomi-muted text-center">
          How people see it in the Library
        </p>
      </div>
      <dl className="grid content-center gap-x-8 gap-y-5 p-6 @xl:grid-cols-2">
        <Fact label="Live release">
          <span className="type-row">{packageVersion(live, live.release)}</span>
          <Dim>
            <Mono>
              {releaseLabel({ number: live.release, digest: live.digest })}
            </Mono>
          </Dim>
        </Fact>
        <Fact label="Uploaded">{formatDateTime(live.created_at)}</Fact>
        <Fact label="Source">
          <Source repo={live.source_repo} commit={live.commit} />
        </Fact>
        <Fact label="From">
          {live.source_repo ? (
            <a
              href={manifestUrl(live.source_repo, live.commit)}
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-1 hover:underline"
            >
              <Mono>aomi.yaml</Mono>
              <ArrowSquareOutIcon className="size-3" aria-hidden />
            </a>
          ) : (
            <Mono>aomi.yaml</Mono>
          )}
        </Fact>
        <Fact label="Built with">
          {buildDescription({ ...live, engine: undefined }).replace(
            /^built with /,
            "",
          )}
        </Fact>
        <Fact label="Runs in">
          Sandbox
          {live.engine ? (
            <Dim>
              engine <Mono>{live.engine}</Mono>
            </Dim>
          ) : null}
        </Fact>
      </dl>
    </section>
  );
}

/** Calls over the 30 days Aomi counts, and who made them. */
function CallsCard({ calls }: { calls: Package["calls"] }) {
  const { data: publisher } = usePublisher();
  if (!calls?.coverage_from)
    return (
      <Card title="Calls">
        <EmptyState compact title="No calls counted yet" />
      </Card>
    );
  const numbers = [
    [calls.calls.toLocaleString("en-US"), "calls"],
    [calls.errors.toLocaleString("en-US"), "failed"],
    [
      formatMs(calls.p95_ms),
      `95% are faster, ${plural(calls.p95_days, "day")}`,
    ],
  ];
  const caller = (place: (typeof calls.where)[number]) => {
    if (!place.agent)
      return {
        mark: <UserIcon className="text-aomi-muted size-4" aria-hidden />,
        name: place.kind === "aomi_chat" ? "Aomi Chat" : "Others",
      };
    return {
      mark: <AgentMark id={place.agent} size={16} />,
      name:
        publisher?.agents.find((agent) => agent.id === place.agent)
          ?.display_name ?? shortName(place.agent),
    };
  };
  return (
    <Card
      title="Calls"
      action={
        <Dim>{callsLabel(calls).note ?? `${plural(calls.days, "day")}`}</Dim>
      }
    >
      <div className="flex flex-wrap gap-x-10 gap-y-3 p-5">
        {numbers.map(([value, label]) => (
          <div key={label}>
            <span className="type-section-page block tabular-nums">
              {value}
            </span>
            <Dim>{label}</Dim>
          </div>
        ))}
      </div>
      {calls.where.length ? (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 px-5 py-3">
          <Dim>Called by</Dim>
          {calls.where.map((place) => {
            const { mark, name } = caller(place);
            return (
              <span
                key={`${place.kind}:${place.agent}`}
                className="type-control flex items-center gap-2"
              >
                {mark}
                {name}
                <Dim>
                  {place.calls.toLocaleString("en-US")}
                  {place.errors ? ` · ${place.errors} failed` : ""}
                </Dim>
              </span>
            );
          })}
        </div>
      ) : null}
    </Card>
  );
}

const SkillsCard = ({ live }: { live: Live }) => (
  <Card
    title="Skills"
    count={live.skills.length}
    help="Opening any skill loads this package’s tools."
  >
    {live.skills.length === 0 ? <EmptyState compact title="No skills" /> : null}
    {live.skills.map((skill) => (
      <Row
        key={skill.id}
        leading={
          <Tile>
            <MagicWandIcon />
          </Tile>
        }
        label={<Mono>{skill.id}</Mono>}
        hint={skill.description}
      />
    ))}
  </Card>
);

const ToolsCard = ({ live }: { live: Live }) => (
  <Card title="Tools" count={live.tools.length}>
    {live.tools.length === 0 ? <EmptyState compact title="No tools" /> : null}
    {live.tools.map((tool) => (
      <Row
        key={tool.name}
        leading={
          <Tile>
            <WrenchIcon />
          </Tile>
        }
        label={<Mono>{tool.name}</Mono>}
        hint={tool.description}
      >
        <span title="Who the tool answers">
          <StatusPill tone={tool.audience === "model" ? "neutral" : "accent"}>
            {tool.audience}
          </StatusPill>
        </span>
      </Row>
    ))}
  </Card>
);

/** The hosts the package's code can call. Anything else is blocked. */
const HostsCard = ({ live }: { live: Live }) => (
  <Card title="Talks to" help="The package’s code can call only these hosts.">
    {live.envelope.hosts.length === 0 ? (
      <EmptyState compact title="No hosts" />
    ) : (
      <ul className="flex flex-col gap-2.5 p-4">
        {live.envelope.hosts.map((host) => (
          <li
            key={host}
            className="type-control flex min-w-0 items-center gap-2"
          >
            <GlobeIcon
              className="text-aomi-muted size-4 shrink-0"
              aria-hidden
            />
            <span className="min-w-0 break-all">{host}</span>
          </li>
        ))}
      </ul>
    )}
  </Card>
);

const GuardsCards = ({ live, verified }: { live: Live; verified: boolean }) => (
  <>
    <Card
      title="Guards"
      footer={
        live.guards && !verified
          ? "Your rules block bad calls now. They count as approval once Aomi verifies the package."
          : undefined
      }
    >
      <Field label="Its own checks on transactions">
        {live.guards ? "Declared" : "None"}
      </Field>
      <Field label="Aomi’s simulation, balance and approval checks">
        Always on
      </Field>
    </Card>
    <HostsCard live={live} />
  </>
);

function SecretsCard({ data, name }: { data: Package; name: string }) {
  return (
    <Card
      title="Secrets"
      count={data.slots.length}
      help="The repo lists the secrets a package needs. A value is never shown again."
    >
      {data.slots.length === 0 ? (
        <EmptyState
          compact
          title={
            data.live
              ? "No secrets needed"
              : "Promote a release to see what secrets it needs"
          }
        />
      ) : (
        data.slots.map((slot) => (
          <SecretRow key={slot.name} name={name} slot={slot} />
        ))
      )}
    </Card>
  );
}

/** What a live release does before Aomi has verified it, and after. */
const UnverifiedCard = ({ live }: { live: Live }) => (
  <Card
    title="Until Aomi verifies it"
    footer={
      live.guards
        ? "Once verified, its rules also count as approval."
        : undefined
    }
  >
    <Field label="Turning it on">Shows a warning first</Field>
    {live.guards ? <Field label="Its rules">Block bad calls</Field> : null}
  </Card>
);

/** What each secret is, on the package's first page. */
const SecretsSummary = ({
  slots,
  onManage,
}: {
  slots: Slot[];
  onManage: () => void;
}) => (
  <Card title="Secrets" action={<More onClick={onManage}>Manage</More>}>
    {slots.map((slot) => (
      <Field key={slot.name} label={<Mono>{slot.name}</Mono>}>
        {slot.status === "missing" ? (
          <StatusPill tone="warning">Missing</StatusPill>
        ) : (
          <Dim>{SLOT_STATUS[slot.status].label}</Dim>
        )}
      </Field>
    ))}
  </Card>
);

function LibraryCard({ data, name }: { data: Package; name: string }) {
  const listing = useListing(name);
  const { listed, delisted, active } = data.package;
  const removed = data.package.listing === "delisted";
  return (
    <Card title="Library">
      <div className="flex min-h-[58px] items-center justify-between gap-3 px-4 py-2.5">
        <div className="min-w-0">
          <p className="type-row">
            {removed ? "Removed by Aomi" : listed ? "Listed" : "Not listed"}
          </p>
          <p className="type-meta text-aomi-muted">
            {removed ? (
              delisted?.reason
            ) : !listed ? (
              <>
                People need a{" "}
                <Link href="/keys" className="underline">
                  code
                </Link>
              </>
            ) : data.live ? (
              "Anyone can add it"
            ) : (
              "Shows once a release is live"
            )}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {active ? null : <StatusPill tone="warning">Off</StatusPill>}
          <Switch
            aria-label="Listed in the Library"
            checked={listed && !removed}
            disabled={listing.isPending || removed}
            onCheckedChange={(next) => listing.mutate(next)}
          />
        </div>
      </div>
      {listing.error ? (
        <Notice className="m-3">{listing.error.message}</Notice>
      ) : null}
    </Card>
  );
}

export function PackageDetailView({ name }: { name: string }) {
  const { data, error, isPending, refetch } = usePackage(name);
  const catalog = usePackageCatalog();
  const releases = useReleases("package", name).data;
  const promote = usePromote("package", name);
  const [picked, setTab] = useState<Tab>("Overview");
  if (isPending) return <LoadingPage label="Loading package" />;
  if (error)
    return (
      <div className={pageFrame}>
        <Notice onRetry={() => void refetch()}>{error.message}</Notice>
      </div>
    );
  const { live } = data;
  const { active } = data.package;
  const tab = !active && picked === "Try it" ? "Overview" : picked;
  const chains = live?.chains ?? catalog.data?.get(data.package.id)?.chains;
  const missing = data.slots.filter((slot) => slot.status === "missing").length;
  // A newer upload that is not live yet.
  const next = releases?.releases.find(
    (release) => release.number > (releases.live ?? 0),
  );
  return (
    <div className={pageFrame}>
      <PageHeader
        leading={
          <PackageTile
            id={data.package.id}
            iconUrl={data.package.icon_url}
            size="detail"
          />
        }
        title={shortName(data.package.id)}
        badges={
          <>
            {data.verified || live ? (
              <VerificationMark verified={data.verified} />
            ) : null}
            {!active ? (
              <StatusPill>Archived</StatusPill>
            ) : live ? (
              <StatusPill tone="success" dot>
                Live
              </StatusPill>
            ) : (
              <StatusPill>No release live</StatusPill>
            )}
            {live ? (
              <StatusPill>{packageKind(live.tools.length)}</StatusPill>
            ) : null}
            {chains?.length ? <Chains chains={chains} /> : null}
          </>
        }
        description={
          data.package.description ? <p>{data.package.description}</p> : null
        }
        actions={
          <>
            {live?.source_repo ? (
              <a
                href={repoUrl(live.source_repo)}
                target="_blank"
                rel="noreferrer"
                className={aomiButton()}
              >
                <GithubLogoIcon />
                Repo
              </a>
            ) : null}
            {next && "size" in next && active ? (
              <AomiButton
                variant="primary"
                busy={promote.isPending}
                onClick={() =>
                  promote.mutate({
                    number: next.number,
                    expectedLive: releases?.live ?? null,
                  })
                }
              >
                <RocketIcon />
                Promote {packageVersion(next, next.number)}
              </AomiButton>
            ) : null}
          </>
        }
      />
      {active ? null : <ArchivedNotice kind="package" name={name} />}
      {promote.error ? <Notice>{promote.error.message}</Notice> : null}
      {!live && active ? (
        <Notice tone="neutral">
          {next ? (
            "Nothing is live yet. Promote a release to turn it on."
          ) : (
            <>
              Nothing is live yet. Publish it, then promote it:{" "}
              <code className="font-mono break-all">
                {publishCommand("package", name)}
              </code>
            </>
          )}
        </Notice>
      ) : null}
      <PageBar
        tabs={
          <SectionTabs
            label="Package sections"
            items={active ? TABS : TABS.filter((item) => item !== "Try it")}
            value={tab}
            onChange={setTab}
            counts={
              live
                ? { Skills: live.skills.length, Tools: live.tools.length }
                : {}
            }
          />
        }
      >
        {missing ? (
          <button
            type="button"
            onClick={() => setTab("Secrets")}
            className="self-start @max-xl:my-2 @xl:ml-auto @xl:self-center"
          >
            <StatusPill tone="warning">
              {plural(missing, "secret")} missing
            </StatusPill>
          </button>
        ) : null}
      </PageBar>
      {tab === "Overview" && live ? <LiveCard data={data} live={live} /> : null}
      {tab === "Overview" ? (
        <Columns
          main={
            live ? (
              <>
                <CallsCard calls={data.calls} />
                <TokensCard data={data} name={name} />
                <SkillsCard live={live} />
                <ToolsCard live={live} />
              </>
            ) : (
              <SecretsCard data={data} name={name} />
            )
          }
          side={
            <>
              <LibraryCard data={data} name={name} />
              {live && !data.verified ? <UnverifiedCard live={live} /> : null}
              {live && data.slots.length ? (
                <SecretsSummary
                  slots={data.slots}
                  onManage={() => setTab("Secrets")}
                />
              ) : null}
              {live ? <HostsCard live={live} /> : null}
              <IconCard id={data.package.id} iconUrl={data.package.icon_url} />
              {active ? (
                <ArchiveButton
                  kind="package"
                  name={name}
                  title={data.package.display_name}
                />
              ) : null}
            </>
          }
        />
      ) : null}
      {tab === "Try it" && live && active ? (
        <TryPackage
          id={data.package.id}
          name={data.package.display_name}
          iconUrl={data.package.icon_url}
        />
      ) : null}
      {!live &&
      (tab === "Try it" ||
        tab === "Skills" ||
        tab === "Tools" ||
        tab === "Guards") ? (
        <Card title={tab}>
          <EmptyState
            compact
            title={
              tab === "Try it"
                ? "Promote a release to try it"
                : `Promote a release to see its ${tab.toLowerCase()}`
            }
            action={
              <AomiButton size="sm" onClick={() => setTab("Releases")}>
                View releases
              </AomiButton>
            }
          />
        </Card>
      ) : null}
      {tab === "Skills" && live ? <SkillsCard live={live} /> : null}
      {tab === "Tools" && live ? <ToolsCard live={live} /> : null}
      {tab === "Guards" && live ? (
        <GuardsCards live={live} verified={data.verified} />
      ) : null}
      {tab === "Secrets" ? <SecretsCard data={data} name={name} /> : null}
      {tab === "Releases" ? (
        <ReleaseHistory kind="package" name={name} />
      ) : null}
    </div>
  );
}
