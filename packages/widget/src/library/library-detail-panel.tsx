"use client";
import { Chip } from "@/ui/aomi/status-pill";
import { Notice } from "@/ui/aomi/notice";
import type {
  AomiPackage,
  AomiPublicPackage,
  PackageScope,
} from "@aomi-labs/client";
import { useState, type ReactNode } from "react";
import {
  ChatCircleIcon,
  CheckCircleIcon,
  CircleNotchIcon,
  FileTextIcon,
  KeyIcon,
  LockIcon,
  PlusIcon,
  TrashIcon,
} from "@/icons/ui-icons";
import { AomiButton } from "@/ui/aomi/button";
import { mainNetworks } from "@/controls/network-metadata";
import { SectionHeader } from "@/ui/aomi/section-header";
import { PackageTile } from "@/icons/package-mark";
import { packageIconUrl } from "@/icons/preview-package-icons";
import { Publisher, RemovedMark, type PackageActions } from "./catalog-row";
import { ToolList } from "./tool-list";
import {
  chainItem,
  isAccountRow,
  needsConnect,
  packageAction,
  personSlots,
  walletLines,
} from "./model";
import { shortDigest } from "@/lib/format";

function Section({
  title,
  count,
  action,
  children,
}: {
  title: string;
  count?: number;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-2.5">
      <SectionHeader title={title} count={count} action={action} />
      {children}
    </section>
  );
}

/** Name over description, with an optional trailing status. */
function Lines({
  rows,
}: {
  rows: { key: string; name: string; description: string; status?: string }[];
}) {
  return (
    <ul className="border-aomi-border divide-aomi-border rounded-card divide-y border">
      {rows.map((row) => (
        <li key={row.key} className="flex gap-3 px-3 py-2.5">
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="type-address [overflow-wrap:anywhere]">
              {row.name}
            </span>
            {row.description ? (
              <span className="type-meta text-aomi-muted">
                {row.description}
              </span>
            ) : null}
          </span>
          {row.status ? (
            <span className="type-meta text-aomi-muted shrink-0">
              {row.status}
            </span>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

/** The chains it works on, as chips with their marks. */
export function ChainsSection(props: { chains: readonly string[] }) {
  const chains = mainNetworks(props.chains, (name) => name);
  if (chains.length === 0) return null;
  return (
    <Section
      title="Networks in Aomi"
      count={chains.length > 1 ? chains.length : undefined}
    >
      <ul className="flex flex-wrap gap-1.5">
        {chains.map(chainItem).map(({ id, label, icon: Icon }) => (
          <li key={id}>
            <Chip round icon={Icon ? <Icon /> : null}>
              {label}
            </Chip>
          </li>
        ))}
      </ul>
    </Section>
  );
}

/** The sites it calls, where its keys go, and whether the publisher holds the secret. */
export function SitesSection({
  hosts,
  keys = [],
  publisherKey = false,
}: {
  hosts: readonly string[];
  keys?: readonly string[];
  publisherKey?: boolean;
}) {
  if (hosts.length === 0 && keys.length === 0 && !publisherKey) return null;
  return (
    <Section
      title="Connects to"
      count={hosts.length > 1 ? hosts.length : undefined}
    >
      {hosts.length > 0 ? (
        <ul className="text-aomi-muted type-address leading-5">
          {hosts.map((host) => (
            <li key={host} className="[overflow-wrap:anywhere]">
              {host}
            </li>
          ))}
        </ul>
      ) : null}
      {keys.map((line) => (
        <p
          key={line}
          className="type-meta text-aomi-muted [overflow-wrap:anywhere]"
        >
          {line}
        </p>
      ))}
      {publisherKey ? (
        <p className="type-meta text-aomi-muted">
          The publisher provides the secret.
        </p>
      ) : null}
    </Section>
  );
}

export function WalletSection({
  row,
  scope,
}: {
  row: AomiPackage;
  scope?: PackageScope;
}) {
  const lines = walletLines(row, scope);
  if (lines.length === 0) return null;
  return (
    <Section title="Wallet">
      {lines.map(({ kind, icon: Icon, title, detail }) => (
        <div key={title} className="flex gap-2.5">
          <Icon className="text-aomi-fg mt-px size-4 shrink-0" />
          <span className="flex min-w-0 flex-col">
            <span className="type-control [overflow-wrap:anywhere]">
              {title}
            </span>
            <span className="type-meta text-aomi-muted">{detail}</span>
          </span>
        </div>
      ))}
    </Section>
  );
}

/** What it can do, by name; a guest sees only how many. */
function ToolsSection({ row }: { row: AomiPublicPackage }) {
  const tools = isAccountRow(row) ? (row.tools ?? []) : [];
  if (tools.length === 0)
    return <SectionHeader title="Tools" count={row.tool_count} />;
  return (
    <section className="flex flex-col gap-1">
      <SectionHeader title="Tools" count={tools.length} />
      <ToolList tools={tools} packageId={row.id} />
    </section>
  );
}

/** The quiet or lasting choices on the left, the one main action on the right. */
function ActivationBar({
  row,
  busy,
  onUse,
  onToggle,
  onConnect,
  onRemove,
  onSignIn,
}: {
  row: AomiPublicPackage;
  busy: boolean;
  onRemove: (row: AomiPackage) => void;
  onSignIn: () => void;
} & PackageActions) {
  if (!isAccountRow(row))
    return (
      <>
        <span className="text-aomi-muted">Sign in to turn it on</span>
        <AomiButton variant="primary" className="ml-auto" onClick={onSignIn}>
          Sign in
        </AomiButton>
      </>
    );
  const action = packageAction(row);
  if (action === "unavailable")
    return <span className="text-aomi-muted">Not in this agent</span>;
  return (
    <>
      {row.removable ? (
        <AomiButton
          variant="ghost"
          className="text-aomi-danger hover:bg-aomi-danger-tint hover:text-aomi-danger -ml-2 px-2"
          disabled={busy}
          onClick={() => onRemove(row)}
        >
          <TrashIcon /> Remove
        </AomiButton>
      ) : null}
      {row.agent_listed ? (
        <span className="text-aomi-muted flex items-center gap-1.5">
          <LockIcon className="size-3.5 shrink-0" /> Always on
        </span>
      ) : null}
      <span className="ml-auto flex items-center gap-1">
        {busy ? (
          <CircleNotchIcon
            aria-label="Saving"
            className="text-aomi-muted size-4 animate-spin"
          />
        ) : action === "connect" ? (
          <AomiButton variant="primary" onClick={() => onConnect(row)}>
            <KeyIcon /> Connect
          </AomiButton>
        ) : action === "turn_on" ? (
          <AomiButton variant="primary" onClick={() => onToggle(row, true)}>
            <PlusIcon /> Turn on
          </AomiButton>
        ) : (
          <>
            {row.agent_listed ? null : (
              <AomiButton variant="ghost" onClick={() => onToggle(row, false)}>
                Turn off
              </AomiButton>
            )}
            <AomiButton variant="primary" onClick={() => onUse(row)}>
              <ChatCircleIcon /> Use in chat
            </AomiButton>
          </>
        )}
      </span>
    </>
  );
}

export function LibraryDetailPanel({
  row,
  busy,
  added,
  error,
  onUse,
  onToggle,
  onConnect,
  onDisconnect,
  onRemove,
  onSignIn,
}: {
  /** A guest's public row shows what the package is, nothing tied to an account. */
  row: AomiPublicPackage;
  busy: boolean;
  /** Just added with a code. */
  added: boolean;
  error: string | null;
  onDisconnect: (row: AomiPackage) => void;
  onRemove: (row: AomiPackage) => void;
  onSignIn: () => void;
} & PackageActions) {
  const account = isAccountRow(row) ? row : null;
  const keys = account ? personSlots(account) : [];
  const publisherKey = account?.slots.some((slot) => slot.owner === "builder");
  const [scrolled, setScrolled] = useState(false);
  return (
    <aside
      aria-label={`${row.display_name} details`}
      className="bg-aomi-raised border-aomi-border flex min-h-0 flex-1 flex-col md:border-l"
    >
      <div
        className="flex min-h-0 flex-1 flex-col overflow-y-auto"
        onScroll={(event) => setScrolled(event.currentTarget.scrollTop > 0)}
      >
        {/* Once scrolled, content passes under this band, clear of the
            shell's close button (top 16px, 28px tall). */}
        <div
          aria-hidden
          /* z-10: local stacking, the sticky header above the scrolling rows. */
          className={`bg-aomi-raised pointer-events-none sticky top-0 z-10 -mb-8 h-[52px] shrink-0 ${scrolled ? "border-aomi-border border-b" : "invisible"}`}
        />
        <div className="flex flex-1 flex-col gap-6 px-6 pt-1 pb-6">
          <header>
            <div className="flex items-start gap-3 pr-8">
              <PackageTile
                id={row.id}
                iconUrl={packageIconUrl(row)}
                size="detail"
              />
              <div className="flex min-w-0 flex-col gap-0.5 pt-0.5">
                <h2 className="type-title [overflow-wrap:anywhere]">
                  {row.display_name}
                </h2>
                <div className="flex items-center gap-1.5">
                  <Publisher row={row} />
                  {account &&
                    !account.listed &&
                    account.listing !== "delisted" && (
                      <LockIcon
                        role="img"
                        aria-label="Private"
                        className="text-aomi-muted size-3.5"
                      />
                    )}
                </div>
                {account?.listing === "delisted" && <RemovedMark />}
              </div>
            </div>
            <p className="type-control text-aomi-muted mt-3">
              {row.description}
            </p>
          </header>

          {account && !account.listed && account.listing !== "delisted" && (
            <div className="type-meta bg-aomi-surface rounded-control flex gap-2.5 p-3">
              <LockIcon className="text-aomi-muted size-4 shrink-0" />
              <div>
                <span className="font-medium">Private package</span>
                <p className="text-aomi-muted mt-1">Added with a code.</p>
              </div>
            </div>
          )}

          {account && keys.length > 0 ? (
            <Section
              title="Your secrets"
              action={
                <>
                  {keys.some((slot) => slot.status === "ready") ? (
                    <AomiButton
                      variant="ghost"
                      size="sm"
                      disabled={busy}
                      onClick={() => onDisconnect(account)}
                    >
                      Delete secrets
                    </AomiButton>
                  ) : null}
                  <AomiButton
                    size="sm"
                    disabled={busy}
                    onClick={() => onConnect(account)}
                  >
                    <PlusIcon /> Add secrets
                  </AomiButton>
                </>
              }
            >
              <Lines
                rows={keys.map((slot) => ({
                  key: slot.name,
                  name: slot.name,
                  description: slot.description,
                  status: slot.status === "ready" ? "Added" : "Not added",
                }))}
              />
            </Section>
          ) : null}

          <ChainsSection chains={row.chains} />

          {account ? <WalletSection row={account} /> : null}

          {row.skills.length > 0 ? (
            <Section title="Instructions" count={row.skills.length}>
              {row.skills.map((skill) => (
                <div key={skill.id} className="type-meta flex gap-2.5 py-0.5">
                  <span className="text-aomi-muted flex h-[18px] w-4 shrink-0 items-center justify-center">
                    <FileTextIcon className="size-4" />
                  </span>
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="first-letter:uppercase">
                      {skill.id.replace(/[-_]+/g, " ")}
                    </span>
                    {/* A package's only skill often repeats the package. */}
                    {skill.description !== row.description ? (
                      <span className="type-meta text-aomi-muted">
                        {skill.description}
                      </span>
                    ) : null}
                  </span>
                </div>
              ))}
            </Section>
          ) : null}

          {row.tool_count > 0 ? <ToolsSection row={row} /> : null}

          <SitesSection
            hosts={account?.envelope.hosts ?? []}
            publisherKey={publisherKey}
          />

          {account?.live.release != null ? (
            <p className="type-meta text-aomi-muted mt-auto">
              Release {account.live.release} ·{" "}
              <span className="type-address">
                {shortDigest(account.live.digest)}
              </span>
            </p>
          ) : null}
        </div>
        {/* While more is below, the last lines fade into the strip; at the
            end the fade covers only the padding. */}
        <div
          aria-hidden
          className="from-aomi-raised pointer-events-none sticky bottom-0 -mt-6 h-6 shrink-0 bg-gradient-to-t to-transparent"
        />
      </div>

      {error ? (
        <Notice className="mx-6 mb-2">{error}</Notice>
      ) : added && account?.enabled ? (
        <p
          role="status"
          className="bg-aomi-success-tint text-aomi-success rounded-control type-meta mx-6 mb-2 flex items-center gap-2 px-3 py-2 font-medium"
        >
          <CheckCircleIcon aria-hidden className="size-3.5 shrink-0" />
          {needsConnect(account)
            ? "Added. Add your secret to use it."
            : "Added and on"}
        </p>
      ) : null}
      <div className="border-aomi-border type-control flex min-h-14 shrink-0 items-center gap-2 border-t px-6 py-3">
        <ActivationBar
          row={row}
          busy={busy}
          onUse={onUse}
          onToggle={onToggle}
          onConnect={onConnect}
          onRemove={onRemove}
          onSignIn={onSignIn}
        />
      </div>
    </aside>
  );
}
