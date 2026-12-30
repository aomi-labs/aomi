import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import {
  createScopedStorage,
  type ScheduledThreadView,
} from "@aomi-labs/client";
import { useRunNotifications } from "./notifications";

const storage = createScopedStorage({ backendUrl: "" });
const task: ScheduledThreadView = {
  id: "job",
  user_id: "alice",
  agent_id: null,
  root_thread_id: "chat",
  intent: "Monitor",
  kind: "cron",
  trigger_at: 1,
  recurrence_seconds: 60,
  last_run_at: null,
  created_at: 1,
  updated_at: 1,
  retired: null,
  paused: false,
  next_run_at: 61,
  last_run: null,
};
const run = {
  thread_id: "child",
  started_at: 20,
  last_active_at: 30,
  status: "needs_signature" as const,
  summary: null,
  notify: false,
  transaction_count: 0,
  confirmed_count: 0,
};

function listen(viewer = "alice") {
  const open = vi.fn();
  const hook = renderHook(
    (tasks: ScheduledThreadView[]) => useRunNotifications(viewer, tasks, open),
    { initialProps: [task] },
  );
  return { ...hook, open };
}

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("shares deliveries across tabs, including failures after a request to sign", () => {
  const show = vi.fn();
  vi.stubGlobal("Notification", Object.assign(show, { permission: "granted" }));
  storage.set("scheduled.notify.alice", "on");
  const first = listen();
  const second = listen();
  const other = listen("bob");
  for (const tab of [first, second, other]) {
    tab.rerender([{ ...task, last_run: run }]);
    tab.rerender([{ ...task, last_run: { ...run, status: "failed" } }]);
  }
  expect(show.mock.calls.map(([, options]) => options.body)).toEqual([
    "To sign",
    "Failed",
  ]);
  expect(other.result.current).toBe(false);
  storage.remove("scheduled.notify.alice");
  act(() => window.dispatchEvent(new Event("storage")));
  expect(second.result.current).toBe(false);
});

it("retries an undelivered pause, skips manual runs and ignores clicks after sign-out", () => {
  const show = vi.fn().mockImplementationOnce(() => {
    throw new Error("Delivery unavailable");
  });
  vi.stubGlobal("Notification", Object.assign(show, { permission: "granted" }));
  vi.spyOn(window, "focus").mockImplementation(() => {});
  storage.set("scheduled.notify.alice", "on");
  const tab = listen();
  const paused = { ...task, paused: true, last_error: "Package v2 changed" };
  tab.rerender([paused, { ...task, manual: true, last_run: run }]);
  expect(show).toHaveBeenCalledTimes(1);
  tab.rerender([paused]);
  expect(show).toHaveBeenCalledTimes(2);
  const notice = show.mock.instances[1] as unknown as Notification;
  notice.close = vi.fn();
  const click = () => notice.onclick?.(new Event("click"));
  click();
  expect(tab.open).toHaveBeenCalledWith("schedules", "job");
  tab.unmount();
  click();
  expect(tab.open).toHaveBeenCalledTimes(1);
});
