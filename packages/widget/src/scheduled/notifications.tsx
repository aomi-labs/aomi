"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import {
  runActive,
  type ScheduledThreadView,
  type ScopedStorage,
} from "@aomi-labs/client";
import { useAomiRuntime } from "@aomi-labs/react";
import type { WorkflowsTab } from "@/frame/navigation";
import { BellIcon, BellSlashIcon } from "@/icons/ui-icons";
import { useWidgetStorage } from "@/lib/widget-storage";
import { useConfirmDialog } from "@/ui/aomi/confirm-dialog";
import { AomiButton } from "@/ui/aomi/button";
import { packageChanged, runState } from "./model";

const change = "aomi:workflow-notifications";
const enabledKey = (viewer: string) => `scheduled.notify.${viewer}`;

function subscribe(update: () => void) {
  window.addEventListener(change, update);
  window.addEventListener("storage", update);
  window.addEventListener("focus", update);
  return () => {
    window.removeEventListener(change, update);
    window.removeEventListener("storage", update);
    window.removeEventListener("focus", update);
  };
}

function enabled(storage: ScopedStorage, viewer: string) {
  return (
    typeof Notification !== "undefined" &&
    Notification.permission === "granted" &&
    storage.get(enabledKey(viewer)) === "on"
  );
}

function useEnabled(storage: ScopedStorage, viewer: string) {
  return useSyncExternalStore(
    subscribe,
    () => enabled(storage, viewer),
    () => false,
  );
}

/** A report is Markdown; a system notification shows plain text. */
const plain = (text: string) =>
  text
    .replace(/(```|~~~)[\s\S]*?(\1|$)/g, " ")
    .replace(/\{\{[^}]*\}\}/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s*(#+|>|[-*])\s+/gm, "")
    .replace(/\*\*|`/g, "")
    .replace(/\s+/g, " ")
    .trim();

type Alert = {
  tag: string;
  title: string;
  body: string;
  target: [WorkflowsTab, string];
};

function alerts(tasks: ScheduledThreadView[]) {
  const result: Alert[] = [];
  for (const task of tasks) {
    if (task.manual) continue;
    const title = task.intent || "Aomi workflow";
    if (task.paused && packageChanged(task)) {
      result.push({
        tag: `${task.id}:paused:${task.last_checked_at ?? task.updated_at}`,
        title,
        body: "Paused because a package it uses was updated.",
        target: ["schedules", task.id],
      });
    }
    const run = task.last_run;
    if (
      !run ||
      runActive(run) ||
      run.status === "superseded" ||
      (run.status === "complete" && run.notify === false)
    )
      continue;
    // A request to sign must not silence a subsequent failure.
    const failure = [
      "partial",
      "expired",
      "rejected",
      "failed",
      "interrupted",
    ].includes(run.status);
    const summary = plain(run.summary ?? "");
    const { label } = runState(run);
    result.push({
      tag: failure ? `${run.thread_id}:${run.status}` : run.thread_id,
      title,
      body:
        run.status === "complete"
          ? summary || label
          : [label, summary].filter(Boolean).join(": "),
      target: ["runs", run.thread_id],
    });
  }
  return result;
}

/** ScheduledSync remounts on account changes. Treat the first list as history
 * without comparing server timestamps to the browser's clock. */
export function useRunNotifications(
  viewer: string,
  tasks: ScheduledThreadView[] | undefined,
  open: (tab: WorkflowsTab, id: string) => void,
) {
  const storage = useWidgetStorage();
  const on = useEnabled(storage, viewer);
  const previous = useRef<Set<string> | null>(null);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (!on || !tasks) {
      previous.current = null;
      return;
    }
    const current = alerts(tasks);
    const before = previous.current;
    const next = new Set(current.map((a) => a.tag));
    if (!before || current.every((a) => before.has(a.tag))) {
      previous.current = next;
      return;
    }
    let cancelled = false;
    const key = `scheduled.notified.${viewer}`;
    function deliver() {
      if (cancelled || !enabled(storage, viewer)) return;
      const shown = new Set(
        storage.getJson<string[]>(key, Array.isArray) ?? [],
      );
      for (const { title, tag, body, target } of current) {
        if (before?.has(tag) || shown.has(tag)) continue;
        try {
          const notice = new Notification(title, {
            tag: storage.key(`${key}.${tag}`),
            body,
          });
          notice.onclick = () => {
            notice.close();
            if (!mounted.current) return;
            window.focus();
            open(...target);
          };
          shown.add(tag);
        } catch {
          // A failed constructor must not mark the alert delivered or block later runs.
          next.delete(tag);
        }
      }
      previous.current = next;
      // Remember recent deliveries across tabs, including an entire large poll.
      storage.setJson(
        key,
        [...shown].slice(-Math.max(100, current.length * 2)),
      );
    }
    if (navigator.locks)
      void navigator.locks.request(storage.key(key), deliver).catch(deliver);
    else deliver();
    return () => {
      cancelled = true;
    };
  }, [tasks, on, viewer, storage, open]);
  return on;
}

export function NotificationToggle({ viewer }: { viewer: string }) {
  const storage = useWidgetStorage();
  const { showNotification } = useAomiRuntime();
  const on = useEnabled(storage, viewer);
  const { confirm, dialog } = useConfirmDialog();
  if (typeof Notification === "undefined") return null;
  const toggle = async () => {
    const key = enabledKey(viewer);
    if (on) {
      storage.remove(key);
      window.dispatchEvent(new Event(change));
      return;
    }
    if (
      !(await confirm({
        title: "Turn on workflow notifications?",
        description:
          "Keep Aomi open in a tab to get alerts on this browser. Workflow names and report previews may appear on your lock screen.",
        confirmLabel: "Turn on",
      }))
    )
      return;
    try {
      if (
        (await Notification.requestPermission()) !== "granted" ||
        Notification.permission !== "granted"
      ) {
        showNotification({
          type: "error",
          title: "Notifications are blocked",
          message: "Allow them for this site in your browser settings.",
        });
        return;
      }
      // Some browsers expose permission but require service-worker delivery.
      new Notification("Notifications are on", {
        body: "Keep Aomi open in a tab to hear about scheduled runs.",
      });
      storage.set(key, "on");
      if (!enabled(storage, viewer)) throw new Error("Preference unavailable");
      window.dispatchEvent(new Event(change));
    } catch {
      storage.remove(key);
      window.dispatchEvent(new Event(change));
      showNotification({
        type: "error",
        title: "Couldn’t enable notifications in this browser",
      });
    }
  };
  const label = on ? "Turn off notifications" : "Turn on notifications";
  return (
    <>
      <AomiButton
        variant="ghost"
        size="icon"
        aria-label={label}
        title={label}
        onClick={() => void toggle()}
      >
        {on ? <BellIcon size={18} /> : <BellSlashIcon size={18} />}
      </AomiButton>
      {dialog}
    </>
  );
}
