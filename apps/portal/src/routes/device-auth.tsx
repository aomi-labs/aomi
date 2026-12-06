import { createFileRoute } from "@tanstack/react-router";

// Aomi CLI 0.x still opens this retired loopback login; tell it to upgrade.
export const Route = createFileRoute("/device-auth")({
  head: () => ({ meta: [{ title: "Update the Aomi CLI — Aomi" }] }),
  component: () => (
    <main className="bg-aomi-bg text-aomi-fg flex min-h-dvh w-full items-center justify-center px-4">
      <section className="flex max-w-[480px] flex-col gap-4">
        <h1 className="text-[24px] font-semibold">
          This Aomi CLI login is retired
        </h1>
        <p className="text-aomi-muted">
          Your Aomi CLI is an old version (0.x) whose browser login no longer
          exists. Update the CLI, then run <code>aomi login</code> again. It
          prints a code and opens the device sign-in page.
        </p>
        <pre className="bg-aomi-surface overflow-x-auto rounded-md p-3 text-[13px]">
          npm install -g @aomi-labs/cli@next{"\n"}aomi login
        </pre>
        <p className="text-aomi-muted">
          Already have a code from a current CLI?{" "}
          <a className="underline" href="/oauth/device">
            Enter it on the device sign-in page
          </a>
          .
        </p>
      </section>
    </main>
  ),
});
