import { createFileRoute } from "@tanstack/react-router";
import Page from "@/features/research/research-article-page";
import { getResearchMetadata } from "@/lib/research";
import { researchArticle } from "@/server-functions";
import { landingHead } from "@/lib/metadata";
export const Route = createFileRoute("/_marketing/research_/$slug")({
  loader: ({ params }) => researchArticle({ data: params.slug }),
  head: ({ params }) => landingHead(getResearchMetadata(params.slug)),
  component: function RoutePage() {
    return <Page post={Route.useLoaderData()} />;
  },
});
