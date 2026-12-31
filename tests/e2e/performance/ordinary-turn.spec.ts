import { writeFile } from "node:fs/promises";
import type { CDPSession } from "@playwright/test";
import { test, expect } from "../journey-fixture";
import type { WidgetPage } from "../pom/widget";
import {
  perfObserverScript,
  readPerfWindow,
  startPerfWindow,
  type PerfSummary,
} from "./observer";

// The fake sends a whole tool turn in one page, which renders in one 40-90 ms
// task at 4x CPU, so the throttled turns only guard against regressions. One
// turn can meet a stall of the runner; the median of several is the widget's.
const THROTTLED_TASK_BUDGET_MS = 100;
const THROTTLED_TURNS = 5;

const longest = (turn: PerfSummary) => Math.max(0, ...turn.longTasks);

async function measureTurn(
  widget: WidgetPage,
  cdp: CDPSession,
  prompt: string,
  rate: number,
): Promise<PerfSummary> {
  await cdp.send("Emulation.setCPUThrottlingRate", { rate });
  await widget.input.fill(prompt);
  await expect(widget.send).toBeEnabled();
  await startPerfWindow(widget.page);
  await widget.send.click();
  await expect(
    widget.replies.filter({ hasText: `Fake reply: ${prompt}` }),
  ).toBeVisible();
  await expect(widget.stop).toBeHidden();
  return readPerfWindow(widget.page);
}

// Tracing snapshots the DOM on the page's main thread for every action and
// assertion, and video recording competes for the runner's CPU: both land inside
// the measured window. The perf JSON and optional CPU profile are attached instead.
test.use({ trace: "off", video: "off" });

// A tool turn must not block the main thread, write to the sidebar or remount
// the widget, nor rebuild the messages above it. AOMI_PERF_PROFILE=1 attaches a
// CPU profile of the 4x CPU turns.
test("an ordinary tool turn has no long tasks, sidebar writes or remounts", async ({
  widget,
  guestOwner,
}, info) => {
  // Portal can show the composer before it has restored the guest cookie.
  // Wait for the settled account before warming the thread.
  if (guestOwner.kind === "cookie") {
    await expect(widget.page.getByTestId("portal-shell")).toHaveAttribute(
      "aria-busy",
      "false",
    );
  }

  await widget.sendAndSettle("hi");
  await widget.page.evaluate(perfObserverScript);
  const cdp = await widget.page.context().newCDPSession(widget.page);
  const profile = process.env.AOMI_PERF_PROFILE === "1";
  let turns: { fullSpeed: PerfSummary; throttled: PerfSummary[] };
  try {
    const fullSpeed = await measureTurn(widget, cdp, "[tool] balance", 1);
    if (profile) {
      await cdp.send("Profiler.enable");
      await cdp.send("Profiler.start");
    }
    const throttled: PerfSummary[] = [];
    for (let turn = 1; turn <= THROTTLED_TURNS; turn++)
      throttled.push(
        await measureTurn(widget, cdp, `[tool] prices ${turn}`, 4),
      );
    turns = { fullSpeed, throttled };
    if (profile) {
      const path = info.outputPath("ordinary-turn.cpuprofile");
      await writeFile(
        path,
        JSON.stringify((await cdp.send("Profiler.stop")).profile),
      );
      await info.attach("cpu-profile", {
        path,
        contentType: "application/json",
      });
    }
  } finally {
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
    await cdp.detach();
  }
  await info.attach("ordinary-turn", {
    body: JSON.stringify(turns, null, 2),
    contentType: "application/json",
  });
  expect(turns.fullSpeed.longTasks).toEqual([]);
  const tasks = turns.throttled.map(longest);
  const median = [...tasks].sort((a, b) => a - b)[tasks.length >> 1];
  expect(median, `longest tasks: ${tasks.join(", ")} ms`).toBeLessThan(
    THROTTLED_TASK_BUDGET_MS,
  );
  for (const metrics of [turns.fullSpeed, ...turns.throttled]) {
    expect(metrics.sidebarMutations).toBe(0);
    expect(metrics.rootReplacements).toBe(0);
    expect(metrics.chatReplacements).toBe(0);
    expect(metrics.historyRewrites).toBe(0);
  }
});
