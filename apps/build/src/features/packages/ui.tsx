import type { ReactNode } from "react";
import { cn } from "@aomi-labs/widget";
import {
  dataTable,
  DetailRow,
  detailValueClass,
  EmptyState,
  ListGroup,
  SectionHeader,
} from "@aomi-labs/widget/host-composition";
import {
  GithubLogoIcon,
  InfoIcon,
  RobotIcon,
  SealCheckIcon,
} from "@aomi-labs/widget/icons";

/** The kit's text input (h36, r10, 14px). */
export const INPUT =
  "border-aomi-border bg-aomi-raised text-aomi-fg rounded-control h-9 min-w-0 flex-1 border px-3 type-row font-normal";

/**
 * A fixed-width trailing cell, so the cells of one list line up as columns.
 * Text and pills sit at the start; `end` pushes an action to the right.
 */
export function Cell({
  width,
  end = false,
  children,
}: {
  width: number;
  end?: boolean;
  children?: ReactNode;
}) {
  return (
    <span
      data-cell=""
      style={{ width }}
      className={cn(
        "flex shrink-0 items-center max-sm:w-auto!",
        end ? "justify-end" : "justify-start",
      )}
    >
      {children}
    </span>
  );
}

/** Below `sm` a row keeps its name and its last cell (the status); the
 * other columns would squeeze the name to a few letters. */
const NARROW_CELLS = "max-sm:[&>[data-cell]:has(~[data-cell])]:hidden";

/** A section header's short note at the right. Hidden on a phone, where it
 * would squeeze the title; the section reads without it. */
export function HeaderNote({ children }: { children: ReactNode }) {
  return (
    <span className="type-meta text-aomi-muted max-sm:hidden">{children}</span>
  );
}

/** Mono text for ids, commits and hosts. */
export function Mono({ children }: { children: ReactNode }) {
  return <span className="type-address">{children}</span>;
}

/**
 * A section: header (title, count, a (?) with the longer explanation, and
 * where its values come from or an action), a list group of rows, and an
 * optional line under it for what needs to stay in view (an error).
 */
export function Card({
  title,
  count,
  origin,
  help,
  action,
  children,
  footer,
}: {
  title: string;
  count?: number;
  origin?: "repo" | "build";
  /** The section's explanation, behind the header's (?) as in Chat. */
  help?: string;
  action?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-2">
      <SectionHeader
        as="h2"
        size="page"
        title={title}
        count={count}
        help={help}
        action={
          action ??
          (origin ? (
            <span className="type-meta text-aomi-muted">
              {origin === "repo" ? "From the repo" : "Set in Build"}
            </span>
          ) : null)
        }
      />
      <ListGroup>{children}</ListGroup>
      {footer ? (
        <p className="type-meta text-aomi-muted px-0.5">{footer}</p>
      ) : null}
    </section>
  );
}

/**
 * A list row with columns: Chat's `ListRow` (leading mark, title 14/500 over a
 * 12px line, the shared row padding), then fixed-width trailing cells.
 */
export function Row({
  leading,
  label,
  hint,
  children,
}: {
  leading?: ReactNode;
  label: ReactNode;
  hint?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className={cn("relative flex min-h-14 items-center gap-4 [padding:var(--aomi-row-padding)]", NARROW_CELLS)}>
      <div className="flex min-w-0 flex-1 items-center gap-3">
        {leading}
        <div className="flex min-w-0 flex-1 flex-col gap-[var(--aomi-caption-gap)]">
          <div className="type-row truncate">{label}</div>
          {hint ? (
            <div className="type-meta text-aomi-muted truncate">{hint}</div>
          ) : null}
        </div>
      </div>
      {children}
    </div>
  );
}

/**
 * The header row over a list of `Row`s: the name column's title, then one
 * title per trailing cell at the same widths. `marked` indents the title past
 * a 32px row mark; `chevron` keeps room for a trailing row chevron.
 */
export function ListHeader({
  title,
  columns,
  marked = true,
  chevron = false,
}: {
  title: string;
  columns: { label?: string; width: number }[];
  marked?: boolean;
  chevron?: boolean;
}) {
  return (
    <div
      className={cn(dataTable.head, "flex h-9 items-center gap-4 px-4", NARROW_CELLS)}
    >
      <span className={cn("min-w-0 flex-1", marked && "pl-11")}>{title}</span>
      {columns.map((column, index) => (
        <Cell key={column.label ?? index} width={column.width}>
          {column.label}
        </Cell>
      ))}
      {chevron ? <span className="w-4 shrink-0" /> : null}
    </div>
  );
}

/** A name in a borderless pill (an agent, a channel, a place a package is
 * used), the same shape as the package chips. States use `StatusPill`, plain
 * labels `Tag`. */
export function NameChip({
  leading,
  children,
}: {
  leading?: ReactNode;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        "bg-aomi-surface-2 text-aomi-fg inline-flex h-6 max-w-full items-center gap-1.5 rounded-full pr-2 type-label",
        leading ? "pl-1" : "pl-2",
      )}
    >
      {leading}
      <span className="truncate">{children}</span>
    </span>
  );
}

/** The verified check after a package's name. */
export function VerifiedCheck() {
  return (
    <SealCheckIcon
      role="img"
      aria-label="Verified"
      className="text-aomi-accent-strong ml-1 inline size-3.5 shrink-0 align-[-2px]"
    />
  );
}

/** The one row of an empty list: the shared empty state, compact. */
export function EmptyRow({
  children,
  description,
}: {
  children: ReactNode;
  description?: ReactNode;
}) {
  return <EmptyState compact title={children} description={description} />;
}

/** A one-line status inside a list (loading, or an error). */
export function MessageRow({ children }: { children: ReactNode }) {
  return (
    <div className="type-control text-aomi-muted px-3.5 py-3">{children}</div>
  );
}

/** Build's detail rows keep the 16px inset of its list rows, so one card's
 * text lines up with the next. */
export const DETAIL_INSET = "sm:px-4";

/**
 * A label and its value, as Chat's Settings rows: the shared `DetailRow`,
 * with the value 12/500 at the row end (wrapping there when long).
 */
export function Field({
  label,
  hint,
  children,
}: {
  label: ReactNode;
  hint?: ReactNode;
  children: ReactNode;
}) {
  return (
    <DetailRow label={label} hint={hint} wrap className={DETAIL_INSET}>
      <div className={detailValueClass}>{children}</div>
    </DetailRow>
  );
}

/** An agent's mark: the accent-subtle circle with the bot glyph (32, 48 or 16). */
export function AgentMark({ size = 32 }: { size?: 16 | 32 | 48 }) {
  return (
    <span
      aria-hidden
      className={cn(
        "bg-aomi-accent-subtle text-aomi-accent-strong flex shrink-0 items-center justify-center rounded-full",
        size === 48 ? "size-12" : size === 32 ? "size-8" : "size-4",
      )}
    >
      <RobotIcon
        className={size === 48 ? "size-6" : size === 32 ? "size-4" : "size-2.5"}
      />
    </span>
  );
}

/** The repository URL a `source_repo` names (`owner/repo` or a full URL). */
export function repoUrl(repo: string): string {
  return /^https?:\/\//.test(repo)
    ? repo.replace(/\/+$/, "")
    : `https://github.com/${repo}`;
}

/**
 * "From aomi.toml at <sha> · Edit in GitHub": where the live release came
 * from. A publish without provenance records no repo or commit; the strip
 * then drops the sha, and without a repo says so in place of the link.
 */
export function SourceStrip({
  repo,
  commit,
  file = "aomi.toml",
}: {
  repo: string | null;
  commit: string | null;
  file?: string;
}) {
  return (
    <p className="text-aomi-muted flex flex-wrap items-center gap-x-1.5 type-meta">
      <GithubLogoIcon className="size-3.5 shrink-0" aria-hidden />
      From <Mono>{file}</Mono>
      {commit ? (
        <>
          at{" "}
          <span className="text-aomi-fg">
            <Mono>{commit.slice(0, 7)}</Mono>
          </span>
        </>
      ) : null}
      <span aria-hidden>·</span>
      {repo ? (
        <a
          href={`${repoUrl(repo)}/blob/${commit ?? "HEAD"}/${file}`}
          target="_blank"
          rel="noreferrer"
          className="text-aomi-fg font-medium hover:underline"
        >
          Edit in GitHub
        </a>
      ) : (
        "no source recorded"
      )}
    </p>
  );
}

/** Two columns: the main sections and a 320px side column that wraps under them. */
export function Columns({ main, side }: { main: ReactNode; side: ReactNode }) {
  return (
    <div className="flex flex-wrap items-start gap-6">
      <div className="flex min-w-0 flex-[999_1_480px] flex-col gap-5">
        {main}
      </div>
      <div className="flex min-w-0 flex-[1_1_320px] flex-col gap-5">{side}</div>
    </div>
  );
}

/** The kit's info strip. */
export function Notice({ children }: { children: ReactNode }) {
  return (
    <div
      role="status"
      className="bg-aomi-surface-2 text-aomi-fg rounded-control flex items-center gap-2.5 px-3 py-2.5 type-meta"
    >
      <InfoIcon className="text-aomi-muted size-4 shrink-0" aria-hidden />
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** How a package's tools run: every release is one sandbox component; with no tools it is instructions only. */
export const packageKind = (tools: number) =>
  tools === 0 ? "Instructions only" : "Sandbox";

/** `1 tool`, `2 tools`. */
export const plural = (count: number, noun: string) =>
  `${count} ${noun}${count === 1 ? "" : "s"}`;

export function formatTime(value: string | number): string {
  const date =
    typeof value === "number" ? new Date(value * 1000) : new Date(value);
  return Number.isNaN(date.getTime())
    ? String(value)
    : date.toLocaleString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
}
