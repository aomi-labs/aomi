import { createFileRoute } from "@tanstack/react-router";
import { RetiredDeviceAuth } from "@/features/cli/retired-device-auth";

// Aomi CLI 0.x opened this path to log in; it now explains the upgrade.
export const Route = createFileRoute("/device-auth")({
  head: () => ({ meta: [{ title: "Update the Aomi CLI — Aomi" }] }),
  component: RetiredDeviceAuth,
});
