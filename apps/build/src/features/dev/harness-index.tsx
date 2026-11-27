import { UrlLink as Link } from "@/components/url-link";

// Index of the dev harness pages. Dev-only, matching the portal's /dev
// convention (theme-audit, widget-auth-e2e).
//
// NAMING — pick the suffix by what the page actually does:
//   <feature>-preview  real feature components over stubbed fetch fixtures;
//                      flows are interactive without auth or a backend
//   <feature>-mock     pure design sketch, no real components (delete once
//                      the design ships)
//   <feature>-e2e      drives real/live services end to end
//   <feature>-audit    measurement rig (contrast, perf, ...)
// New pages go in this list with the matching suffix.
const HARNESSES = [
  {
    href: "/dev/integrations-preview",
    name: "Integrations preview",
    description:
      "The real Integrations page (Telegram bots: add, change agent, remove) over in-memory channel fixtures with a light/dark switch.",
  },
  {
    href: "/dev/operate-preview",
    name: "Operate preview",
    description:
      "The real Operate tabs (observability, transactions, usage, logs) plus the agent drill-down, served from BFF-shaped fixtures.",
  },
] as const;

export default function DevIndexPage() {
  return (
    <main className="bg-aomi-bg min-h-screen">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-6 py-10">
        <div className="space-y-3">
          <p className="text-aomi-muted type-eyebrow">Dev</p>
          <h1 className="type-title-page text-aomi-fg">
            Feature harnesses
          </h1>
          <p className="text-aomi-muted max-w-2xl type-row font-normal">
            Fixture-driven previews of real pages — no GitHub session or backend
            needed. Not linked from the product shell.
          </p>
        </div>
        <div className="flex flex-col gap-4">
          {HARNESSES.map((harness) => (
            <Link
              key={harness.href}
              href={harness.href}
              className="border-aomi-border bg-aomi-raised hover:border-aomi-muted-soft rounded-control border px-5 py-4 transition-colors"
            >
              <div className="text-aomi-fg type-row font-normal">
                {harness.name}
              </div>
              <p className="text-aomi-muted mt-1 type-meta leading-5">
                {harness.description}
              </p>
              <p className="text-aomi-muted mt-2 type-address">
                {harness.href}
              </p>
            </Link>
          ))}
        </div>
        <div className="space-y-2">
          <p className="text-aomi-muted type-eyebrow">
            Naming
          </p>
          <dl className="text-aomi-muted space-y-1 type-meta leading-5">
            <div className="flex gap-2">
              <dt className="text-aomi-fg w-36 shrink-0 type-address">
                &lt;feature&gt;-preview
              </dt>
              <dd>Real components over fixture data — interactive, no auth.</dd>
            </div>
            <div className="flex gap-2">
              <dt className="text-aomi-fg w-36 shrink-0 type-address">
                &lt;feature&gt;-mock
              </dt>
              <dd>
                Design sketch only, no real components. Delete after ship.
              </dd>
            </div>
            <div className="flex gap-2">
              <dt className="text-aomi-fg w-36 shrink-0 type-address">
                &lt;feature&gt;-e2e
              </dt>
              <dd>Drives real services end to end.</dd>
            </div>
            <div className="flex gap-2">
              <dt className="text-aomi-fg w-36 shrink-0 type-address">
                &lt;feature&gt;-audit
              </dt>
              <dd>Measurement rig (contrast, perf, coverage).</dd>
            </div>
          </dl>
        </div>
      </div>
    </main>
  );
}
