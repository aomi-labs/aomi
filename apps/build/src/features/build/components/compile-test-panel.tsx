import { cn } from "@aomi-labs/widget";
import { CheckIcon, PlayIcon, TerminalIcon } from "@aomi-labs/widget/icons";
import { aomiButton } from "@aomi-labs/widget/controls";

type CompileTestPanelProps = {
  compileDone: boolean;
  testDone: boolean;
  busy: "compile" | "test" | null;
  onCompile: () => void;
  onTest: () => void;
};

/** Explicit Compile + smoke test — builder language (no CLI codenames). */
export function CompileTestPanel({
  compileDone,
  testDone,
  busy,
  onCompile,
  onTest,
}: CompileTestPanelProps) {
  return (
    <div className="border-aomi-border bg-aomi-raised mx-auto my-2 max-w-3xl space-y-3 rounded-card border p-4">
      <div>
        <p className="text-aomi-fg type-meta font-medium">
          Verify before you ship
        </p>
        <p className="text-aomi-muted mt-0.5 type-meta leading-5">
          Compile the generated package and run its checks.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={onCompile}
          disabled={compileDone || busy !== null}
          className={cn(
            aomiButton({ variant: "primary" }),
            compileDone &&
              "border-aomi-success-line text-aomi-success bg-transparent hover:bg-transparent disabled:opacity-100",
          )}
        >
          {compileDone ? (
            <CheckIcon className="size-3.5" />
          ) : (
            <TerminalIcon className="size-3.5" />
          )}
          {busy === "compile"
            ? "Compiling…"
            : compileDone
              ? "Compiled"
              : "Compile"}
        </button>
        <button
          type="button"
          onClick={onTest}
          disabled={!compileDone || testDone || busy !== null}
          className={cn(
            "inline-flex h-8 items-center gap-1.5 rounded-control border px-3 type-control font-medium transition-colors",
            testDone
              ? "border-aomi-success-line text-aomi-success"
              : "border-aomi-border text-aomi-fg hover:bg-aomi-hover disabled:opacity-40",
          )}
        >
          {testDone ? (
            <CheckIcon className="size-3.5" />
          ) : (
            <PlayIcon className="size-3.5" />
          )}
          {busy === "test"
            ? "Testing…"
            : testDone
              ? "Smoke test passed"
              : "Smoke test"}
        </button>
      </div>
      {compileDone && testDone ? (
        <p className="text-aomi-success type-meta">
          Looking good — ship when you’re ready.
        </p>
      ) : null}
    </div>
  );
}
