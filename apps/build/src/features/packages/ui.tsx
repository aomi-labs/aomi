import type { ReactNode } from "react";
import { cn } from "@aomi-labs/widget";
import {
  dataTable,
  IdentityMark,
  ListGroup,
  MarkStack,
  PackageMark,
  SectionHeader,
} from "@aomi-labs/widget/host-composition";
import {
  CaretRightIcon,
  GithubLogoIcon,
  SealCheckIcon,
} from "@aomi-labs/widget/icons";
import { shortDigest } from "@aomi-labs/widget/controls";
import { UrlLink as Link } from "@/components/url-link";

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
        "flex shrink-0 items-center @max-3xl:w-auto!",
        end ? "justify-end" : "justify-start",
      )}
    >
      {children}
    </span>
  );
}

/** On a narrow page a row keeps its name and its last cell (the status); the
 * other columns would squeeze the name to a few letters. */
const NARROW_CELLS = "@max-3xl:[&>[data-cell]:has(~[data-cell])]:hidden";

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
 * A section: header (title, count, a (?) with a longer explanation, an
 * action), its rows in one frame, and an optional line under it for what needs
 * to stay in view (an error).
 */
export function Card({
  title,
  count,
  help,
  action,
  children,
  footer,
  className,
}: {
  title: string;
  count?: number;
  /** The section's explanation, behind the header's (?) as in Chat. */
  help?: string;
  action?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  /** The frame's own classes, for one that holds no rows. */
  className?: string;
}) {
  return (
    <section className="flex min-w-0 flex-col gap-3">
      <SectionHeader
        as="h2"
        title={title}
        count={count}
        help={help}
        action={action}
      />
      <ListGroup className={className}>{children}</ListGroup>
      {footer ? (
        <p className="type-meta text-aomi-muted px-0.5">{footer}</p>
      ) : null}
    </section>
  );
}

const more =
  "type-control text-aomi-muted hover:text-aomi-fg flex items-center gap-1 transition-colors";

/** A section header's way to where all of it is: a page, or a tab. */
export const More = ({
  href,
  onClick,
  children = "View all",
}: {
  href?: string;
  onClick?: () => void;
  children?: ReactNode;
}) => {
  const body = (
    <>
      {children}
      <CaretRightIcon className="size-3" aria-hidden />
    </>
  );
  return href ? (
    <Link href={href} className={more}>
      {body}
    </Link>
  ) : (
    <button type="button" onClick={onClick} className={more}>
      {body}
    </button>
  );
};

/** A row title's link covers the whole row. */
export const ROW_LINK =
  "after:absolute after:inset-0 after:content-[''] hover:underline";

/** A row or a key without a mark of its own: a glyph on a grey tile. */
export const Tile = ({ children }: { children: ReactNode }) => (
  <span
    aria-hidden
    className="bg-aomi-surface-2 text-aomi-muted rounded-control flex size-8 shrink-0 items-center justify-center [&>svg]:size-4"
  >
    {children}
  </span>
);

/** Muted 12px text beside a value, or in place of one. */
export const Dim = ({ children }: { children: ReactNode }) => (
  <span className="type-meta text-aomi-muted truncate">{children}</span>
);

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
    <div
      className={cn(
        "relative flex min-h-[62px] items-center gap-4 px-4 py-2.5",
        NARROW_CELLS,
      )}
    >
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
 * The header row over a list of `Row`s, on a page wide enough for columns: the name column's title, then one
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
      className={cn(
        dataTable.head,
        "flex h-9 items-center gap-4 px-4 @max-3xl:hidden",
      )}
    >
      <span className={cn("min-w-0 flex-1", marked && "pl-11")}>{title}</span>
      {columns.map((column, index) => (
        <Cell key={column.label ?? index} width={column.width}>
          {column.label}
        </Cell>
      ))}
      {chevron ? <span className="w-3.5 shrink-0" /> : null}
    </div>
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

/** A fact about a thing: what it is, muted, and its value at the row end. */
export function Field({
  label,
  children,
}: {
  label: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-11 items-center justify-between gap-4 px-4 py-2">
      <span className="type-meta text-aomi-muted shrink-0">{label}</span>
      <span className="type-control flex min-w-0 flex-wrap items-center justify-end gap-x-2 text-right [overflow-wrap:anywhere]">
        {children}
      </span>
    </div>
  );
}

/** An agent's mark: the round lace drawn from its id, so each agent has its own. */
export function AgentMark({
  id,
  size = 32,
}: {
  id: string;
  size?: 16 | 32 | 48;
}) {
  return <IdentityMark id={id} kind="agent" size={size} />;
}

/** The marks of a few agents in one stack, named on hover. */
export function AgentMarks({
  agents,
}: {
  agents: { id: string; display_name: string }[];
}) {
  const names = agents.map((agent) => agent.display_name).join(", ");
  return (
    <span role="img" aria-label={names} title={names} className="flex shrink-0">
      <MarkStack
        marks={agents.map((agent) => (
          <AgentMark key={agent.id} id={agent.id} size={16} />
        ))}
      />
    </span>
  );
}

/** The marks of a few packages in one stack, named on hover. */
export function PackageMarks({
  packages,
}: {
  packages: { id: string; display_name: string; icon_url: string | null }[];
}) {
  const names = packages.map((pkg) => pkg.display_name).join(", ");
  return (
    <span role="img" aria-label={names} title={names} className="flex shrink-0">
      <MarkStack
        marks={packages.map((pkg) => (
          <PackageMark key={pkg.id} id={pkg.id} iconUrl={pkg.icon_url} />
        ))}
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

/** Where a live release came from: its repo and commit. A publish without
 * provenance records neither. */
export function Source({
  repo,
  commit,
}: {
  repo: string | null;
  commit: string | null;
}) {
  return (
    <span className="type-meta text-aomi-muted flex min-w-0 items-center gap-1.5">
      <GithubLogoIcon className="size-3.5 shrink-0" aria-hidden />
      {repo ? (
        <span className="text-aomi-fg truncate">{repo}</span>
      ) : (
        <span className="truncate">No source recorded</span>
      )}
      {commit ? <Mono>{shortDigest(commit)}</Mono> : null}
    </span>
  );
}

/** The live release's aomi.yaml on GitHub, at its commit. */
export const manifestUrl = (repo: string, commit: string | null) =>
  `${repoUrl(repo)}/blob/${commit ?? "HEAD"}/aomi.yaml`;

/** One number in a `Stats` band. */
export type Stat = {
  label: string;
  value: ReactNode;
  note?: ReactNode;
  href?: string;
  /** Its bars over time. */
  chart?: ReactNode;
};

/** Four numbers and how each one moved, in one band. */
export function Stats({ label, items }: { label: string; items: Stat[] }) {
  const cell =
    "border-aomi-border flex min-w-0 flex-col px-4 pt-3.5 pb-3 even:border-l nth-[n+3]:border-t @3xl:not-first:border-l @3xl:nth-[n+3]:border-t-0";
  return (
    <section
      aria-label={label}
      className="border-aomi-border bg-aomi-raised rounded-card grid grid-cols-2 border @3xl:grid-cols-4"
    >
      {items.map(({ label: name, value, note, href, chart }) => (
        <div key={name} className={cell}>
          <p className="type-meta text-aomi-muted">
            {href ? (
              <Link href={href} className="hover:text-aomi-fg hover:underline">
                {name}
              </Link>
            ) : (
              name
            )}
          </p>
          <p className="mt-0.5 flex items-baseline gap-x-2 @max-3xl:flex-wrap">
            <span className="type-title-page whitespace-nowrap tabular-nums">
              {value}
            </span>
            <span className="type-meta text-aomi-muted @3xl:truncate">
              {note}
            </span>
          </p>
          <div className="mt-auto h-10 pt-2.5">{chart}</div>
        </div>
      ))}
    </section>
  );
}

/** Two columns: the main sections and a 320px side column that goes under them. */
export function Columns({ main, side }: { main: ReactNode; side: ReactNode }) {
  return (
    <div className="grid items-start gap-6 @3xl:grid-cols-[minmax(0,1fr)_320px]">
      <div className="flex min-w-0 flex-col gap-7">{main}</div>
      <div className="flex min-w-0 flex-col gap-7">{side}</div>
    </div>
  );
}

/** Display the release as a text-only or Rust package. */
export const packageKind = (tools: number) =>
  tools === 0 ? "Text-only" : "Rust";
