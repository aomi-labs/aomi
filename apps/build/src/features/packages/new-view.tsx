import {
  NavigationTab,
  navigationTabClass,
} from "@aomi-labs/widget/controls";
import type { ReactNode } from "react";
import {
  CodeIcon,
  GithubLogoIcon,
  InfoIcon,
  PlugIcon,
  RobotIcon,
  SparkleIcon,
} from "@aomi-labs/widget/icons";
import { Tag } from "@aomi-labs/widget/host-composition";

import { UrlLink as Link } from "@/components/url-link";
import { PageHeader } from "@/components/control-plane/page";

const CARD =
  "border-aomi-border bg-aomi-raised rounded-card flex flex-col gap-2.5 border p-[18px]";

function Choice({
  href,
  icon,
  title,
  body,
  tag,
  first = false,
}: {
  href?: string;
  icon: ReactNode;
  title: string;
  body: string;
  tag: string;
  first?: boolean;
}) {
  const content = (
    <>
      <span
        className={`rounded-control flex size-9 items-center justify-center [&_svg]:size-4 ${first ? "bg-aomi-accent-subtle text-aomi-accent-strong" : "bg-aomi-surface-2 text-aomi-muted"}`}
      >
        {icon}
      </span>
      <span className="type-row">{title}</span>
      <span className="type-control text-aomi-muted">{body}</span>
      <span className="mt-auto flex">
        <Tag
          className={
            first ? "bg-aomi-accent-subtle text-aomi-accent-strong" : undefined
          }
        >
          {tag}
        </Tag>
      </span>
    </>
  );
  if (!href) return <div className={`${CARD} opacity-60`}>{content}</div>;
  const external = href.startsWith("http");
  return external ? (
    <a href={href} target="_blank" rel="noreferrer" className={`${CARD} hover:border-aomi-muted-soft`}>
      {content}
    </a>
  ) : (
    <Link href={href} className={`${CARD} hover:border-aomi-muted-soft`}>
      {content}
    </Link>
  );
}

/** Where a new package or agent starts. Build holds neither: both live in the repo. */
export function NewView() {
  return (
    <div className="mx-auto flex w-full max-w-[880px] flex-col gap-6 px-4 pb-16 pt-8 sm:px-8">
      <PageHeader
        title="New"
        description={<p>Make a package, or set up an agent that uses packages.</p>}
      />
      <div className="flex flex-col items-start gap-3">
        <nav aria-label="What to make" className="flex gap-1">
          <NavigationTab active onClick={() => undefined}>
            Package
          </NavigationTab>
          <Link href="/agents" className={navigationTabClass}>
            Agent
          </Link>
        </nav>
        <p className="type-control text-aomi-muted">
          A package holds skills and tools. Pick how it gets its tools.
        </p>
        <div className="type-meta text-aomi-muted flex flex-col gap-1">
          <span className="flex items-center gap-2">
            <span className="text-aomi-fg flex w-[72px] shrink-0 items-center gap-1.5 font-medium">
              <GithubLogoIcon className="size-3.5" aria-hidden />
              Package
            </span>
            Lives in a GitHub repo. Changes ship by commit and deploy.
          </span>
          <span className="flex items-center gap-2">
            <span className="text-aomi-fg flex w-[72px] shrink-0 items-center gap-1.5 font-medium">
              <RobotIcon className="size-3.5" aria-hidden />
              Agent
            </span>
            Lives in the repo file. Add an [[agents]] table to aomi.toml.
          </span>
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Choice
          first
          href="/create"
          icon={<SparkleIcon />}
          title="Describe it"
          body="Tell Aomi what you want. Review the plan and the files it writes, then release."
          tag="Fastest"
        />
        <Choice
          href="/settings/integrations"
          icon={<GithubLogoIcon />}
          title="Import from GitHub"
          body="Connect a repository that already has an aomi.toml file."
          tag="Your code"
        />
        <Choice
          href="https://aomi.dev/docs"
          icon={<CodeIcon />}
          title="Start from the template"
          body="A small Rust package with one tool, ready to edit and release."
          tag="Your code"
        />
        <Choice
          icon={<PlugIcon />}
          title="Connect an MCP server"
          body="Point at a server you already run. Aomi lists its tools and calls them."
          tag="Later"
        />
      </div>
      <div className="bg-aomi-surface-2 rounded-control flex items-center gap-2.5 px-3 py-2.5 type-meta">
        <InfoIcon className="text-aomi-muted size-4 shrink-0" aria-hidden />
        <span className="min-w-0">
          Built with an older SDK? It is already listed under Packages. Upgrade
          it there.
        </span>
        <Link href="/packages" className="ml-auto shrink-0 font-medium">
          Go to Packages
        </Link>
      </div>
    </div>
  );
}
