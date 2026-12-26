import { expect, it } from "vitest";
import { ideaMessage } from "./onboarding";

it("sends everything an idea's card shows, and only that", () => {
  const idea = {
    label: "Copper token slides after mine reopens",
    prompt: "What happens to Copper next?",
    context: "Copper −8.03% change 24h",
    source: "DefiLlama · 2026-12-18 13:20 UTC",
    url: "https://news.example/copper",
  };
  const message = ideaMessage(idea);
  expect(message).toBe(
    [
      idea.prompt,
      `Story: “${idea.label}” ${idea.url}`,
      `Figure: ${idea.context} · ${idea.source}`,
    ].join("\n\n"),
  );
  expect(ideaMessage({ label: "How?", prompt: "How?" })).toBe("How?");
});
