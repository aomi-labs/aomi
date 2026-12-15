import { createFileRoute } from "@tanstack/react-router";
import Screen from "@/features/settings/settings-section";

export const Route = createFileRoute("/_control/settings/")({
  component: () => <Screen params={{ section: "general" }} />,
});
