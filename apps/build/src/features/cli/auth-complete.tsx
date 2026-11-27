import { cn } from "@aomi-labs/widget";
import {
  CheckCircleIcon,
  TerminalIcon,
  WarningCircleIcon,
} from "@aomi-labs/widget/icons";

import { BuildLogo } from "@/components/brand/build-logo";

export default function CliAuthCompletePage({
  searchParams,
}: {
  searchParams: { status?: string | string[] };
}) {
  const failed = searchParams.status === "failed";
  const Icon = failed ? WarningCircleIcon : CheckCircleIcon;

  return (
    <main className="bg-aomi-bg text-aomi-fg relative flex min-h-screen items-center justify-center overflow-hidden p-6">
      <div
        aria-hidden="true"
        className="bg-aomi-surface-2 pointer-events-none absolute -top-32 h-72 w-72 rounded-full blur-3xl"
      />
      <section className="border-aomi-border bg-aomi-raised animate-fade-up relative w-full max-w-md overflow-hidden rounded-shell border p-8 text-center shadow-popover">
        <div className="flex justify-center">
          <BuildLogo />
        </div>

        <div
          className={cn(
            "mx-auto mt-8 flex size-14 items-center justify-center rounded-full",
            failed
              ? "bg-aomi-danger-tint text-aomi-danger"
              : "bg-aomi-success-tint text-aomi-success",
          )}
        >
          <Icon aria-hidden="true" className="size-7" />
        </div>

        <p className="text-aomi-muted mt-5 type-eyebrow">
          Aomi Build CLI
        </p>
        <h1 className="type-title-page mt-2">
          {failed ? "Authorization failed" : "Authorization received"}
        </h1>
        <p className="text-aomi-muted mx-auto mt-3 max-w-sm type-row font-normal leading-6">
          {failed
            ? "Return to your terminal for details, then try signing in again."
            : "Aomi Build will finish signing you in and continue your deployment from the terminal."}
        </p>

        <div className="border-aomi-border bg-aomi-surface-2 mt-7 flex items-center justify-center gap-2 rounded-card border px-4 py-3">
          <TerminalIcon aria-hidden="true" className="text-aomi-muted size-4" />
          <span className="type-row font-normal">Return to your terminal</span>
        </div>
        <p className="text-aomi-muted mt-4 type-meta">This window is safe to close.</p>
      </section>
    </main>
  );
}
