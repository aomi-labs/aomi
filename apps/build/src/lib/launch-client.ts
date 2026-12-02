// Build's one @aomi-labs/deploy/launch client, bound to its route mounts.
// Only `githubAppInstallUrl` leaves the Build server: the Edge forwards its
// install start to the backend.

import { createLaunchClient } from "@aomi-labs/deploy/launch";
import { buildFetch } from "@/lib/session-expiry";

export const launch = createLaunchClient({ fetch: buildFetch });

/** Sign out, and clear the previous account's wizard state even when that fails. */
export async function signOutGitHub(): Promise<void> {
  try {
    await launch.signOutGitHub();
  } finally {
    try {
      window.localStorage.removeItem("aomi_launch");
    } catch {
      /* Storage may be unavailable. */
    }
  }
}
