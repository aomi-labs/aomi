import { createFileRoute, notFound } from "@tanstack/react-router";
import DevOperatePreview from "@/features/dev/operate-preview";

export const Route = createFileRoute("/dev/operate-preview")({
  beforeLoad: () => {
    if (process.env.NODE_ENV === "production") throw notFound();
  },
  component: () => <DevOperatePreview />,
});
