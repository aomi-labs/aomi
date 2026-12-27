import type { NotificationType } from "@aomi-labs/react";
import {
  CheckCircleIcon,
  InfoIcon,
  WalletIcon,
  WarningCircleIcon,
} from "@/icons/ui-icons";
import { cn } from "@/lib/cn";

const icons = {
  notice: [InfoIcon, "text-aomi-muted"],
  success: [CheckCircleIcon, "text-aomi-success"],
  error: [WarningCircleIcon, "text-aomi-danger"],
  wallet: [WalletIcon, "text-aomi-muted"],
} as const satisfies Record<NotificationType, unknown>;

export function NotificationIcon({ type }: { type: NotificationType }) {
  const [Icon, tone] = icons[type];
  return (
    <Icon
      aria-hidden
      data-notification-icon={type}
      className={cn("mt-0.5 size-4 shrink-0", tone)}
    />
  );
}
