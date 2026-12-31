"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, LazyMotion, domMax } from "motion/react";
import * as m from "motion/react-m";
import { useNotification, type Notification } from "@aomi-labs/react";
import { DURATION, still } from "@/ui/aomi/motion";
import { ModalCloseButton } from "@/ui/aomi/modal-shell";
import { NotificationIcon } from "@/ui/notification-icon";
import { useWidgetOverlay } from "@/ui/widget-scope";
import { useOnboarding } from "./onboarding";

/** Says why a message was not sent, until one is. Guests read it under the
 * message box instead. */
export const staysUp = ({ duration }: Notification) => duration === Infinity;

const EASE = [0.2, 0.8, 0.2, 1] as const;

/** Short messages at the top right, newest first. They wait while you point
 * at one or tab into it. */
export function NotificationToaster() {
  const { notifications, dismissNotification } = useNotification();
  const guest = Boolean(useOnboarding());
  const overlay = useWidgetOverlay();
  const [paused, setPaused] = useState(false);
  const [used, setUsed] = useState(false);
  const visible = notifications.filter(
    (notification) =>
      notification.kind !== "payment_required" &&
      !(guest && staysUp(notification)),
  );
  if (visible.length && !used) setUsed(true);
  // The server has no overlay, so the first render must have no toasts either.
  if (!overlay || !used) return null;
  const quiet = still();
  return createPortal(
    <section
      aria-label="Notifications"
      aria-live="polite"
      onPointerEnter={() => setPaused(true)}
      onPointerLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      className="z-toast fixed top-[calc(var(--aomi-safe-top,0px)+72px)] right-4 flex w-[min(352px,calc(100vw-2rem))] flex-col gap-2 max-sm:inset-x-0 max-sm:mx-auto"
    >
      <LazyMotion features={domMax}>
        <AnimatePresence
          mode="popLayout"
          // The last message can leave from under the pointer.
          onExitComplete={() => setPaused(false)}
        >
          {visible.map((notification) => (
            <m.div
              key={notification.id}
              layout={!quiet}
              initial={quiet ? false : { opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{
                opacity: 0,
                transition: { duration: quiet ? 0 : DURATION.fast / 1000 },
              }}
              transition={{ duration: DURATION.slow / 1000, ease: EASE }}
            >
              <NotificationToast
                notification={notification}
                paused={paused}
                dismiss={() => dismissNotification(notification.id)}
              />
            </m.div>
          ))}
        </AnimatePresence>
      </LazyMotion>
    </section>,
    overlay,
  );
}

function NotificationToast({
  notification,
  paused,
  dismiss,
}: {
  notification: Notification;
  paused: boolean;
  dismiss: () => void;
}) {
  const left = useRef(notification.duration ?? 6000);
  const leave = useRef(dismiss);
  useEffect(() => {
    leave.current = dismiss;
  });
  useEffect(() => {
    if (paused || !Number.isFinite(left.current)) return;
    const since = Date.now();
    const timer = window.setTimeout(() => leave.current(), left.current);
    return () => {
      window.clearTimeout(timer);
      left.current -= Date.now() - since;
    };
  }, [paused]);
  return (
    <div className="border-aomi-border bg-aomi-raised text-aomi-fg rounded-card shadow-popover flex w-full min-w-0 items-start gap-2.5 border p-3">
      <NotificationIcon type={notification.type} />
      <div className="type-row min-w-0 flex-1 text-left font-normal break-words">
        <div>{notification.title}</div>
        {notification.message &&
          notification.message !== notification.title && (
            <div className="text-aomi-muted type-meta mt-0.5">
              {notification.message}
            </div>
          )}
      </div>
      <ModalCloseButton
        label="Close notification"
        onClick={dismiss}
        className="-my-1 -mr-1"
      />
    </div>
  );
}
