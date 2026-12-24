import { execFileSync } from "node:child_process";
import { copyFile, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Reporter, Suite } from "@playwright/test/reporter";

// A self-contained, shareable set of recordings. Leave network traces with
// the private runner, since they can contain auth cookies and challenges.
export default class Proof implements Reporter {
  private readonly frontend: string | undefined;
  constructor(private readonly options: { hosted?: boolean }) {
    // Capture the checkout before the build. Parallel commits may land while the suite runs.
    this.frontend =
      options.hosted || process.env.JOURNEY_PORTAL_URL
        ? process.env.ONBOARDING_FRONTEND_SHA
        : execFileSync("git", ["rev-parse", "HEAD"], {
            encoding: "utf8",
          }).trim() +
          (execFileSync("git", ["status", "--porcelain"], {
            encoding: "utf8",
          }).trim()
            ? " (working tree modified)"
            : "");
  }

  private suite!: Suite;
  onBegin(_config: unknown, suite: Suite) {
    this.suite = suite;
  }

  async onEnd() {
    const hosted = this.options.hosted;
    const cases = this.suite
      .allTests()
      .filter(
        (test) => hosted || test.location.file.endsWith("/onboarding.spec.ts"),
      );
    if (!cases.some((test) => test.results.length)) return;
    const now = new Date().toISOString();
    const directory = join(
      "output",
      "playwright",
      hosted ? "onboarding-live" : "onboarding-local",
      now.replaceAll(":", "-"),
    );
    await mkdir(directory, { recursive: true });
    const frontend = this.frontend;
    const backend = hosted
      ? process.env.ONBOARDING_BACKEND_SHA
      : "Fixture replies";
    const environment = hosted
      ? new URL(process.env.AOMI_HOSTED_E2E_PORTAL_URL!).origin
      : "Playwright journeys · controlled agent and opening, real Portal auth";
    const recordings = [];
    for (const test of cases) {
      for (const result of test.results) {
        const source = result.attachments.find(
          (file) => file.name === "video",
        )?.path;
        const project = test.parent.project()?.name;
        const file: string | undefined = source
          ? `${String(recordings.length + 1).padStart(2, "0")}.webm`
          : undefined;
        if (file && source) await copyFile(source, join(directory, file));
        recordings.push({
          project,
          title: test.title,
          attempt: result.retry + 1,
          status: result.status,
          start: result.startTime,
          durationMs: result.duration,
          file,
          expectation: test.annotations.find((a) => a.type === "rubric")
            ?.description,
        });
      }
    }
    await writeFile(
      join(directory, "manifest.json"),
      JSON.stringify(
        { now, environment, frontend, backend, recordings },
        null,
        2,
      ) + "\n",
    );
    const escape = (s: string) =>
      s
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;");
    await writeFile(
      join(directory, "index.html"),
      `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Onboarding proof</title><style>body{font:16px/1.5 system-ui;max-width:980px;padding:2rem;margin:auto;overflow-wrap:anywhere}video{display:block;width:100%;max-height:70vh;background:#f6f7fa}article{border-top:1px solid #ccc;padding-bottom:2rem}small{color:#595959}</style>
<h1>Onboarding · ${hosted ? "live agent" : "controlled agent"}</h1>
<p>${escape(environment)} · ${now}</p><small>Frontend ${escape(frontend ?? "unknown")}<br>Backend ${escape(backend ?? "unknown")}</small>
<p>Statuses reflect browser checks. Agent answers require review against the rubric.</p>
${recordings.map((r) => `<article><h2>${escape(r.title)}</h2><p>${escape(r.project ?? "")} · attempt ${r.attempt} · <strong>${r.status}</strong> · ${(r.durationMs / 1000).toFixed(1)}s</p>${r.expectation ? `<p>${escape(r.expectation)}</p>` : ""}${r.file ? `<video controls preload="metadata" src="${r.file}"></video>` : "Recording missing"}</article>`).join("\n")}`,
    );
    console.log("Onboarding evidence:", join(directory, "index.html"));
  }
}
