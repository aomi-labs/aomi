import { createFileRoute } from "@tanstack/react-router";

/** New chat with guest onboarding. The Edge sends known browsers to `/` instead. */
export const Route = createFileRoute("/_app/start")({});
