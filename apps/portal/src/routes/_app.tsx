import { createFileRoute } from "@tanstack/react-router";
import { PortalAomiFrame } from "@/components/shell/portal-aomi-frame";

/**
 * Chat, Portfolio and Workflows share one frame. It stays mounted as the URL
 * moves between them, so a chat keeps streaming under another page.
 */
export const Route = createFileRoute("/_app")({ component: PortalAomiFrame });
