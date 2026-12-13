import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  buildArtifactSrcDoc,
  renderMermaidOffline,
  SandboxedArtifactCard,
  sanitizeSvgMarkup,
} from "./artifact-frame";

afterEach(cleanup);

describe("SandboxedArtifactCard security & rendering", () => {
  it("isolates HTML artifacts with sandbox='allow-scripts' only (never allow-same-origin) and strict CSP", () => {
    const built = buildArtifactSrcDoc(
      "html",
      "<div><h1>Onboarding Step 1</h1></div>",
      "frame-1",
    );
    expect(built.sandbox).toBe("allow-scripts");
    expect(built.sandbox).not.toContain("allow-same-origin");
    expect(built.srcDoc).toContain("Content-Security-Policy");
    expect(built.srcDoc).toContain("default-src 'none'");
    expect(built.srcDoc).toContain("Onboarding Step 1");
  });

  it("renders SVG artifacts with empty sandbox and strips script/event handlers", () => {
    const dirty =
      '<svg onclick="alert(1)"><script>fetch("https://evil.test")</script><circle cx="10" cy="10" r="8"/></svg>';
    const cleaned = sanitizeSvgMarkup(dirty);
    expect(cleaned).not.toContain("<script");
    expect(cleaned).not.toContain("onclick");
    expect(cleaned).toContain("<circle");

    const built = buildArtifactSrcDoc("svg", dirty, "frame-svg");
    expect(built.sandbox).toBe("");
    expect(built.srcDoc).not.toContain("evil.test");
    expect(built.srcDoc).toContain("<circle");
  });

  it("renders Mermaid flowcharts and sequence diagrams offline without network calls", () => {
    const flow = renderMermaidOffline(
      "flowchart LR\nA[Connect Wallet] -->|Sign| B[Fund Account] == ready ==> C[Swap] -- yes --> D[Done]",
    );
    expect(flow.supported).toBe(true);
    if (flow.supported) {
      expect(flow.svg).toContain("Connect Wallet");
      expect(flow.svg).toContain("Fund Account");
      expect(flow.svg).toContain("Sign");
      expect(flow.svg).toContain("ready");
      expect(flow.svg).toContain("yes");
      expect(flow.svg).toContain("Done");
    }

    const seq = renderMermaidOffline(
      "sequenceDiagram\nUser->>Aomi: Swap 100 USDC\nAomi-->>User: Review Commit",
    );
    expect(seq.supported).toBe(true);
    if (seq.supported) {
      expect(seq.svg).toContain("Swap 100 USDC");
      expect(seq.svg).toContain("Review Commit");
    }
  });

  it("falls back cleanly to source view for unsupported Mermaid diagram types", () => {
    render(
      <SandboxedArtifactCard
        kind="mermaid"
        content={"gantt\n  title Roadmap\n  section Phase 1"}
      />,
    );
    expect(screen.getByText(/Showing source:/)).toBeVisible();
    expect(screen.getByText(/title Roadmap/)).toBeVisible();
    expect(document.querySelector("iframe")).toBeNull();
  });

  it("renders dotted inline-labeled Mermaid flowchart branches without dropping them", () => {
    const flow = renderMermaidOffline(
      [
        "flowchart LR",
        "A[Draft] --> B[Review]",
        "B --> C[Signed]",
        "C --> D[Confirmed]",
        "B -. rejected .-> X[Cancelled]",
      ].join("\n"),
    );
    expect(flow.supported).toBe(true);
    if (flow.supported) {
      expect(flow.svg).toContain("Draft");
      expect(flow.svg).toContain("Review");
      expect(flow.svg).toContain("Signed");
      expect(flow.svg).toContain("Confirmed");
      expect(flow.svg).toContain("Cancelled");
      expect(flow.svg).toContain("rejected");
      expect(flow.svg).toContain('stroke-dasharray="5 4"');
    }
  });

  it("visibly falls back to source instead of silently dropping unsupported flowchart statements", () => {
    const content = [
      "flowchart LR",
      "A[Draft] --> B[Review]",
      "A & B --> C[Merged]",
    ].join("\n");
    const result = renderMermaidOffline(content);
    expect(result.supported).toBe(false);
    if (!result.supported) {
      expect(result.reason).toContain(
        "Unsupported Mermaid flowchart statement",
      );
    }

    render(<SandboxedArtifactCard kind="mermaid" content={content} />);
    expect(screen.getByText(/Showing source:/)).toBeVisible();
    expect(document.querySelector("code")?.textContent).toContain(
      "A & B --> C[Merged]",
    );
    expect(document.querySelector("iframe")).toBeNull();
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
    expect(screen.getByText("Sandboxed preview")).toBeVisible();

    const iframe = screen.getByTitle("Onboarding flow");
    expect(iframe.tagName).toBe("IFRAME");
    expect(iframe).toHaveAttribute("sandbox", "allow-scripts");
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
