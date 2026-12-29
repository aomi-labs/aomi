import "@tanstack/react-start/server-only";
import { postHref, posts } from "@/lib/research";
import { contentUrls } from "./sitemap-content";

const SITE = "https://aomi.dev";

type SitemapEntry = {
  url: string;
  changeFrequency: "weekly" | "monthly";
  priority: number;
};

function sitemap(): SitemapEntry[] {
  // Static high-priority entries: agent surfaces and human landing pages.
  const staticEntries: SitemapEntry[] = [
    {
      url: `${SITE}/`,
      changeFrequency: "weekly",
      priority: 1.0,
    },
    {
      url: `${SITE}/agents`,
      changeFrequency: "weekly",
      priority: 0.9,
    },
    {
      url: `${SITE}/skill.md`,
      changeFrequency: "weekly",
      priority: 0.9,
    },
    {
      url: `${SITE}/agents.md`,
      changeFrequency: "weekly",
      priority: 0.9,
    },
    {
      url: `${SITE}/faq.md`,
      changeFrequency: "weekly",
      priority: 0.8,
    },
    {
      url: `${SITE}/agents/build`,
      changeFrequency: "weekly",
      priority: 0.9,
    },
    {
      url: `${SITE}/agents/build.md`,
      changeFrequency: "weekly",
      priority: 0.9,
    },
    {
      url: `${SITE}/agents/transact`,
      changeFrequency: "weekly",
      priority: 0.9,
    },
    {
      url: `${SITE}/agents/transact.md`,
      changeFrequency: "weekly",
      priority: 0.9,
    },
    {
      url: `${SITE}/llms.txt`,
      changeFrequency: "weekly",
      priority: 0.9,
    },
    {
      url: `${SITE}/llms-full.txt`,
      changeFrequency: "weekly",
      priority: 0.8,
    },
  ];

  // Docs live on Mintlify (proxied at /docs) and publish their own sitemap
  // at /docs/sitemap.xml — see robots.ts.

  // Keep the published article URLs consistent with their canonical links.
  // The catalog's date is publication, not a reliable last-modified timestamp.
  const articleEntries: SitemapEntry[] = posts.map((post) => ({
    url: `${SITE}${postHref(post)}`,
    changeFrequency: "monthly" as const,
    priority: 0.7,
  }));

  // Examples and playground content (HTML only — no .md mirrors yet).
  const exampleEntries: SitemapEntry[] = contentUrls("examples")
    .filter((url) => url !== "/examples/")
    .map((url) => ({
      url: `${SITE}${url}`,
      changeFrequency: "weekly" as const,
      priority: 0.6,
    }));

  const playgroundEntries: SitemapEntry[] = contentUrls("playground")
    .filter((url) => url !== "/playground/")
    .map((url) => ({
      url: `${SITE}${url}`,
      changeFrequency: "weekly" as const,
      priority: 0.6,
    }));

  return [
    ...staticEntries,
    ...articleEntries,
    ...exampleEntries,
    ...playgroundEntries,
  ];
}

function escapeXml(value: string): string {
  return value.replace(
    /[&<>"']/g,
    (character) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&apos;",
      })[character]!,
  );
}

export function GET() {
  const body =
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    sitemap()
      .map(
        (entry) =>
          `<url>\n<loc>${escapeXml(entry.url)}</loc>\n` +
          `<changefreq>${entry.changeFrequency}</changefreq>\n` +
          `<priority>${entry.priority}</priority>\n</url>\n`,
      )
      .join("") +
    "</urlset>\n";
  return new Response(body, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, max-age=0, must-revalidate",
    },
  });
}
