import { describe, expect, it } from "vitest";
import { landingHead } from "./metadata";
import { getResearchMetadata, postHref, posts } from "./research";
describe("Landing SEO metadata", () => {
  it("keeps default site and absolute sharing-image metadata", () => {
    expect(landingHead().meta).toContainEqual({
      property: "og:image",
      content: "https://aomi.dev/og.png",
    });
    expect(landingHead().meta).toContainEqual({
      name: "twitter:card",
      content: "summary_large_image",
    });
  });
  it("keeps noindex and markdown alternate links on agent pages", () => {
    const result = landingHead({
      title: "Agent",
      robots: { index: false, follow: false },
      alternates: { types: { "text/markdown": "/agents.md" } },
      twitter: { title: "Agent" },
    });
    expect(result.meta).toContainEqual({
      name: "robots",
      content: "noindex, nofollow",
    });
    expect(result.meta).toContainEqual({
      name: "twitter:card",
      content: "summary",
    });
    expect(result.links).toContainEqual({
      rel: "alternate",
      type: "text/markdown",
      href: "https://aomi.dev/agents.md",
    });
  });
  it("emits the same absolute canonical article URL for either route, from the published catalog", () => {
    const urls = posts.map((post) => postHref(post));
    expect(new Set(urls).size).toBe(urls.length);
    for (const post of posts) {
      // Both article routes call this shared head generator with the slug.
      const result = landingHead(getResearchMetadata(post.slug));
      const canonical = `https://aomi.dev${postHref(post)}`;
      expect(result.links).toContainEqual({
        rel: "canonical",
        href: canonical,
      });
      expect(result.meta).toContainEqual({
        property: "og:url",
        content: canonical,
      });
    }
  });
  it("replaces parent OpenGraph fields for articles and emits their publication date", () => {
    const result = landingHead({
      openGraph: {
        title: "Research",
        type: "article",
        url: "/research/article",
        publishedTime: "2026-09-18",
      },
    });
    expect(result.meta).toContainEqual({
      property: "article:published_time",
      content: "2026-09-18",
    });
    expect(result.meta).toContainEqual({
      property: "og:url",
      content: "https://aomi.dev/research/article",
    });
    expect(
      result.meta.filter(
        (meta) => "property" in meta && meta.property === "og:image",
      ),
    ).toEqual([]);
  });
});
