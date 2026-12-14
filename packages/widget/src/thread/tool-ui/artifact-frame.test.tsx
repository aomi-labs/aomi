import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildArtifactSrcDoc, SandboxedArtifactCard } from "./artifact-frame";

afterEach(cleanup);

describe("SandboxedArtifactCard security & rendering", () => {
  it.each(["html", "svg"] as const)(
    "blocks active markup and navigation in %s previews",
    (kind) => {
      const built = buildArtifactSrcDoc(
        kind,
        `
      <meta http-equiv="refresh" content="0;url=https://external.test">
      <script>location.replace("https://external.test")</script>
      <a href="https://external.test">Details</a>
      <svg><a xlink:href="https://external.test"><circle r="8" /></a></svg>
      <p>Static content</p>`,
      );
      expect(built.sandbox).toBe("");
      expect(built.srcDoc).toContain("default-src 'none'");
      expect(built.srcDoc).not.toMatch(
        /external\.test|<script|script-src|refresh/i,
      );
      expect(built.srcDoc).toContain("Static content");
    },
  );

  it("renders SVG artifacts with empty sandbox and strips script/event handlers", () => {
    const dirty =
      '<svg onclick="alert(1)"><script>fetch("https://evil.test")</script><circle cx="10" cy="10" r="8"/></svg>';
    const built = buildArtifactSrcDoc("svg", dirty);
    expect(built.sandbox).toBe("");
    expect(built.srcDoc).not.toMatch(/evil.test|onclick/);
    expect(built.srcDoc).toContain("<circle");
  });

  it("shows all Mermaid branches as inert source", () => {
    const content = "flowchart LR\nA --> B\nB -. rejected .-> X[Cancelled]";
    render(<SandboxedArtifactCard kind="mermaid" content={content} />);
    expect(document.querySelector("iframe")).toBeNull();
    expect(document.querySelector("code")?.textContent).toBe(content);
  });

  it("explains how to copy when clipboard access is denied in source view", async () => {
    vi.stubGlobal("navigator", {
      clipboard: { writeText: vi.fn().mockRejectedValue(new Error("Denied")) },
    });
    try {
      render(
        <SandboxedArtifactCard kind="mermaid" content="graph LR; A-->B" />,
      );
      fireEvent.click(screen.getByRole("button", { name: "Copy source" }));
      expect(await screen.findByRole("alert")).toHaveTextContent(
        "copy it manually",
      );
      expect(screen.getByText("graph LR; A-->B")).toBeVisible();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("toggles between sandboxed Preview and Code views and opens expanded modal", () => {
    render(
      <SandboxedArtifactCard
        kind="html"
        title="Onboarding flow"
        content="<section><p>Welcome to Aomi</p></section>"
      />,
    );

    expect(screen.getByText("Onboarding flow")).toBeVisible();
    expect(screen.getByText("Static preview")).toBeVisible();

    const iframe = screen.getByTitle("Onboarding flow");
    expect(iframe.tagName).toBe("IFRAME");
    expect(iframe).toHaveAttribute("sandbox", "");
    expect(iframe).toHaveAttribute("referrerpolicy", "no-referrer");

    fireEvent.click(screen.getByRole("radio", { name: "Code" }));
    expect(screen.getByText(/Welcome to Aomi/)).toBeVisible();
    expect(screen.queryByTitle("Onboarding flow")).toBeNull();

    fireEvent.click(screen.getByRole("radio", { name: "Preview" }));
    expect(screen.getByTitle("Onboarding flow")).toBeVisible();

    fireEvent.click(screen.getByRole("button", { name: "Expand preview" }));
    expect(
      screen.getByText(/Isolated preview with no access to wallets/i),
    ).toBeVisible();
  });
});
