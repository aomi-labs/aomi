// @vitest-environment node
import { describe, expect, it } from "vitest";
import { GET } from "./home";

describe("Landing homepage", () => {
  it("serves search metadata in the initial document head", async () => {
    const response = await GET();
    const html = await response.text();
    const head = html.split("</head>")[0];
    expect(response.headers.get("content-type")).toContain("text/html");
    expect(head).toContain('<html lang="en">');
    expect(head).toContain('<link rel="canonical" href="https://aomi.dev/"');
    expect(head).toContain(
      '<meta name="description" content="Aomi turns intent',
    );
  });
});
