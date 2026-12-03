import { createFileRoute } from "@tanstack/react-router";
import { BuildReviewPage } from "@/features/build-review/build-review-page";
import { landingHead } from "@/lib/metadata";

// The cap lives in the URL fragment, so the page renders in the browser only.
export const Route = createFileRoute("/b/$id")({
  ssr: false,
  head: () =>
    landingHead({
      title: "Review a Build | Aomi",
      description:
        "See every transaction, its effects and fees, then pay and sign.",
      robots: { index: false, follow: false },
    }),
  component: function BuildReviewRoute() {
    const { id } = Route.useParams();
    return <BuildReviewPage id={id} />;
  },
});
