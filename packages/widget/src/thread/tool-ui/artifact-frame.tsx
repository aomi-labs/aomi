"use client";

import { cn } from "@/lib/cn";
import type { SyntaxHighlighterProps } from "@assistant-ui/react-markdown";
import { type FC, useEffect, useId, useMemo, useRef, useState } from "react";
import {
  ArrowSquareOutIcon,
  CheckIcon,
  CodeIcon,
  CopyIcon,
  EyeIcon,
  ShieldCheckIcon,
} from "@/icons/ui-icons";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/ui/dialog";
import { Segmented } from "@/ui/aomi/segmented";
import { TooltipIconButton } from "../tooltip-icon-button";

export type ArtifactKind = "html" | "svg" | "mermaid";

export type ArtifactPayload = {
  kind: ArtifactKind;
  content: string;
  title?: string;
};

const LANGUAGE_TO_KIND: Record<string, ArtifactKind> = {
  html: "html",
  htm: "html",
  svg: "svg",
  mermaid: "mermaid",
  mmd: "mermaid",
};

const KIND_LABELS: Record<ArtifactKind, string> = {
  html: "HTML Preview",
  svg: "SVG Preview",
  mermaid: "Mermaid Diagram",
};

// Strict CSP: zero external fetches, zero cookie/storage/wallet access.
const HTML_CSP =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:;";
const STATIC_CSP =
  "default-src 'none'; style-src 'unsafe-inline'; img-src data:;";

const MIN_INLINE_HEIGHT = 180;
const DEFAULT_INLINE_HEIGHT = 320;
const MAX_INLINE_HEIGHT = 560;

export function normalizeArtifactKind(
  language: string | undefined,
): ArtifactKind | null {
  if (!language) return null;
  const key = language.trim().toLowerCase();
  return Object.hasOwn(LANGUAGE_TO_KIND, key) ? LANGUAGE_TO_KIND[key] : null;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Defense-in-depth sanitization for static SVG artifacts (in addition to
 * `sandbox=""` and strict CSP on the iframe).
 */
export function sanitizeSvgMarkup(raw: string): string {
  return raw
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<foreignObject\b[^>]*>[\s\S]*?<\/foreignObject>/gi, "")
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/javascript\s*:/gi, "");
}

type MermaidRenderResult =
  | { supported: true; svg: string }
  | { supported: false; reason: string };

type FlowNode = {
  id: string;
  label: string;
  shape: "rect" | "round" | "diamond" | "circle";
};

type FlowEdge = {
  from: string;
  to: string;
  label?: string;
  dashed: boolean;
};

const nodePatterns: [RegExp, FlowNode["shape"]][] = [
  [/^([A-Za-z0-9_-]+)\(\((.+)\)\)$/, "circle"],
  [/^([A-Za-z0-9_-]+)\(\[(.+)\]\)$/, "round"],
  [/^([A-Za-z0-9_-]+)\{\{(.+)\}\}$/, "diamond"],
  [/^([A-Za-z0-9_-]+)\{(.+)\}$/, "diamond"],
  [/^([A-Za-z0-9_-]+)\[\((.+)\)\]$/, "rect"],
  [/^([A-Za-z0-9_-]+)\[\[(.+)\]\]$/, "rect"],
  [/^([A-Za-z0-9_-]+)\((.+)\)$/, "round"],
  [/^([A-Za-z0-9_-]+)\[(.+)\]$/, "rect"],
  [/^([A-Za-z0-9_-]+)$/, "rect"],
];

function parseFlowNodeToken(raw: string): FlowNode | null {
  const token = raw.trim();
  for (const [regex, shape] of nodePatterns) {
    const match = token.match(regex);
    if (match) {
      const id = match[1];
      const rawLabel = (match[2] ?? id).trim().replace(/^["']|["']$/g, "");
      return { id, label: rawLabel || id, shape };
    }
  }
  return null;
}

function renderFlowchartSvg(
  lines: string[],
  direction: string,
): MermaidRenderResult {
  const nodes = new Map<string, FlowNode>();
  const edges: FlowEdge[] = [];
  // Each pattern captures just the edge label. Stick to the current offset
  // so arrows inside quoted or bracketed node labels are not treated as edges.
  const connectors = [
    /-\.\s+([^.]+?)\s+\.->?/y,
    /--\s+([^-]+?)\s+--[>-]/y,
    /==\s+([^=]+?)\s+==[>=]/y,
    /(?:-\.->?|-->|==>|---|<-->|~~~)\s*(?:\|([^|]+)\|)?/y,
  ];

  for (const raw of lines) {
    const line = raw.replace(/;$/, "").trim();
    if (
      !line ||
      /^(?:subgraph|end|classDef|class|style|linkStyle|click|direction)\b/i.test(
        line,
      )
    ) {
      continue;
    }
    let quote = "";
    let depth = 0;
    let start = 0;
    let previous: Omit<FlowEdge, "to"> | undefined;
    for (let i = 0; i <= line.length; i++) {
      let connector: RegExpExecArray | null = null;
      if (i < line.length) {
        const ch = line[i];
        if (quote) {
          if (ch === quote) quote = "";
          continue;
        }
        if (ch === '"' || ch === "'") quote = ch;
        if ("[({".includes(ch)) depth++;
        if ("])}".includes(ch)) depth = Math.max(0, depth - 1);
        if (depth || !"-=<~".includes(ch)) continue;
        for (const pattern of connectors) {
          pattern.lastIndex = i;
          connector = pattern.exec(line);
          if (connector) break;
        }
        if (!connector) continue;
      }

      const node = parseFlowNodeToken(line.slice(start, i));
      if (!node) {
        return {
          supported: false,
          reason: `Unsupported Mermaid flowchart statement: "${line.slice(0, 60)}"`,
        };
      }
      const existing = nodes.get(node.id);
      if (
        !existing ||
        (existing.label === existing.id && node.label !== node.id)
      ) {
        nodes.set(node.id, node);
      }
      if (previous) edges.push({ ...previous, to: node.id });
      if (!connector) break;
      previous = {
        from: node.id,
        label: connector[1]?.trim() || undefined,
        dashed: connector[0].startsWith("-."),
      };
      start = i + connector[0].length;
      i = start - 1;
    }
  }

  const order = [...nodes.keys()];
  if (order.length === 0) {
    return { supported: false, reason: "No diagram nodes found" };
  }

  // Assign topological layers via BFS from roots.
  const incoming = new Set(edges.map((edge) => edge.to));
  const outgoing = new Map<string, string[]>();
  for (const { from, to } of edges) {
    const targets = outgoing.get(from) ?? [];
    targets.push(to);
    outgoing.set(from, targets);
  }

  const layer = new Map<string, number>();
  const queue = order.filter((id) => !incoming.has(id));
  if (queue.length === 0) queue.push(order[0]);
  for (const id of queue) layer.set(id, 0);

  let cursor = 0;
  while (cursor < queue.length) {
    const current = queue[cursor++];
    const currentLayer = layer.get(current) ?? 0;
    for (const next of outgoing.get(current) ?? []) {
      const candidate = currentLayer + 1;
      if ((layer.get(next) ?? -1) < candidate && candidate < order.length) {
        layer.set(next, candidate);
        queue.push(next);
      }
    }
  }

  const horizontal = direction === "LR" || direction === "RL";
  const nodeW = 156;
  const nodeH = 44;
  const gapX = horizontal ? 64 : 28;
  const gapY = horizontal ? 24 : 56;
  const pad = 24;

  const coords = new Map<string, { x: number; y: number }>();
  const layerSizes = new Map<number, number>();
  let maxRight = 0;
  let maxBottom = 0;
  for (const id of order) {
    const level = layer.get(id) ?? 0;
    const index = layerSizes.get(level) ?? 0;
    layerSizes.set(level, index + 1);
    const x = pad + (horizontal ? level : index) * (nodeW + gapX);
    const y = pad + (horizontal ? index : level) * (nodeH + gapY);
    coords.set(id, { x, y });
    maxRight = Math.max(maxRight, x + nodeW);
    maxBottom = Math.max(maxBottom, y + nodeH);
  }

  const width = Math.max(320, maxRight + pad);
  const height = Math.max(140, maxBottom + pad);

  const edgeSvg = edges
    .map((edge) => {
      const from = coords.get(edge.from);
      const to = coords.get(edge.to);
      if (!from || !to) return "";
      const x1 = horizontal ? from.x + nodeW : from.x + nodeW / 2;
      const y1 = horizontal ? from.y + nodeH / 2 : from.y + nodeH;
      const x2 = horizontal ? to.x : to.x + nodeW / 2;
      const y2 = horizontal ? to.y + nodeH / 2 : to.y;
      const midX = (x1 + x2) / 2;
      const midY = (y1 + y2) / 2;
      const path = horizontal
        ? `M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}`
        : `M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`;
      const dash = edge.dashed ? ' stroke-dasharray="5 4"' : "";
      const labelEl = edge.label
        ? `<rect x="${midX - Math.min(72, edge.label.length * 3.5 + 8)}" y="${midY - 9}" width="${Math.min(144, edge.label.length * 7 + 16)}" height="18" rx="4" fill="Canvas" stroke="ButtonBorder" /><text x="${midX}" y="${midY + 3.5}" text-anchor="middle" font-size="10.5" fill="CanvasText">${escapeHtml(edge.label)}</text>`
        : "";
      return `<path d="${path}" fill="none" stroke="GrayText" stroke-width="1.5"${dash} marker-end="url(#aomi-m-arrow)" />${labelEl}`;
    })
    .join("");

  const nodeSvg = order
    .map((id) => {
      const node = nodes.get(id)!;
      const pos = coords.get(id)!;
      const cx = pos.x + nodeW / 2;
      const cy = pos.y + nodeH / 2;
      const label = escapeHtml(
        node.label.length > 22 ? `${node.label.slice(0, 21)}…` : node.label,
      );
      let shapeEl: string;
      if (node.shape === "diamond") {
        shapeEl = `<polygon points="${cx},${pos.y - 4} ${pos.x + nodeW},${cy} ${cx},${pos.y + nodeH + 4} ${pos.x},${cy}" fill="ButtonFace" stroke="CanvasText" stroke-width="1.3" />`;
      } else {
        const rx =
          node.shape === "circle" ? nodeH / 2 : node.shape === "round" ? 18 : 8;
        shapeEl = `<rect x="${pos.x}" y="${pos.y}" width="${nodeW}" height="${nodeH}" rx="${rx}" fill="ButtonFace" stroke="CanvasText" stroke-width="1.3" />`;
      }
      return `${shapeEl}<text x="${cx}" y="${cy + 4}" text-anchor="middle" font-size="12" font-weight="600" fill="CanvasText">${label}</text>`;
    })
    .join("");

  return {
    supported: true,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" style="max-width:100%;height:auto;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;">
  <defs>
    <marker id="aomi-m-arrow" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill="GrayText" />
    </marker>
  </defs>
  ${edgeSvg}
  ${nodeSvg}
</svg>`,
  };
}

function renderSequenceSvg(lines: string[]): MermaidRenderResult {
  const participants: string[] = [];
  const messages: Array<{
    from: string;
    to: string;
    text: string;
    dashed: boolean;
  }> = [];

  const ensure = (name: string) => {
    if (!participants.includes(name)) participants.push(name);
  };

  for (const line of lines) {
    if (/^(?:autonumber|title|activate|deactivate|Note\b)/i.test(line)) {
      continue;
    }
    const partMatch = line.match(
      /^(?:participant|actor)\s+([^\s]+)(?:\s+as\s+(.+))?$/i,
    );
    if (partMatch) {
      ensure(partMatch[1]);
      continue;
    }
    const msgMatch = line.match(
      /^([^\s:-]+)\s*(-->>|->>|-->|->)\s*([^\s:-]+)\s*:\s*(.+)$/,
    );
    if (msgMatch) {
      ensure(msgMatch[1]);
      ensure(msgMatch[3]);
      messages.push({
        from: msgMatch[1],
        to: msgMatch[3],
        text: msgMatch[4].trim(),
        dashed: msgMatch[2].startsWith("--"),
      });
      continue;
    }
    return {
      supported: false,
      reason: `Unsupported Mermaid sequence statement: "${line.slice(0, 60)}"`,
    };
  }

  if (participants.length === 0 || messages.length === 0) {
    return { supported: false, reason: "No sequence messages found" };
  }

  const colW = 160;
  const pad = 28;
  const topY = 20;
  const headerH = 34;
  const rowH = 44;
  const width = Math.max(340, pad * 2 + (participants.length - 1) * colW + 120);
  const height = topY + headerH + messages.length * rowH + 36;
  const xFor = (name: string) => pad + 60 + participants.indexOf(name) * colW;

  const lifelines = participants
    .map((p) => {
      const x = xFor(p);
      return `<rect x="${x - 56}" y="${topY}" width="112" height="${headerH}" rx="7" fill="ButtonFace" stroke="CanvasText" stroke-width="1.3" />
      <text x="${x}" y="${topY + 21}" text-anchor="middle" font-size="12" font-weight="600" fill="CanvasText">${escapeHtml(p)}</text>
      <line x1="${x}" y1="${topY + headerH}" x2="${x}" y2="${height - 16}" stroke="ButtonBorder" stroke-dasharray="4 4" />`;
    })
    .join("");

  const arrows = messages
    .map((msg, idx) => {
      const y = topY + headerH + 28 + idx * rowH;
      const x1 = xFor(msg.from);
      const x2 = xFor(msg.to);
      const midX = (x1 + x2) / 2;
      const dash = msg.dashed ? ' stroke-dasharray="5 4"' : "";
      const label = escapeHtml(
        msg.text.length > 34 ? `${msg.text.slice(0, 33)}…` : msg.text,
      );
      return `<line x1="${x1}" y1="${y}" x2="${x2}" y2="${y}" stroke="CanvasText" stroke-width="1.4"${dash} marker-end="url(#aomi-s-arrow)" />
      <text x="${midX}" y="${y - 7}" text-anchor="middle" font-size="11" fill="CanvasText">${label}</text>`;
    })
    .join("");

  return {
    supported: true,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" style="max-width:100%;height:auto;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;">
  <defs>
    <marker id="aomi-s-arrow" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill="CanvasText" />
    </marker>
  </defs>
  ${lifelines}
  ${arrows}
</svg>`,
  };
}

/**
 * Offline, zero-network Mermaid renderer for flowcharts and sequence diagrams.
 * Unsupported diagram types or statements visibly fall back to source view
 * instead of silently dropping branches.
 */
export function renderMermaidOffline(source: string): MermaidRenderResult {
  const lines = source
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith("%%"));
  if (lines.length === 0) {
    return { supported: false, reason: "Empty Mermaid diagram" };
  }
  const header = lines[0];
  const flowMatch = header.match(/^(?:flowchart|graph)\s+(TD|TB|LR|RL|BT)\b/i);
  if (flowMatch) {
    return renderFlowchartSvg(lines.slice(1), flowMatch[1].toUpperCase());
  }
  if (/^sequenceDiagram\b/i.test(header)) {
    return renderSequenceSvg(lines.slice(1));
  }
  return {
    supported: false,
    reason: "Offline preview supports flowchart/graph and sequenceDiagram",
  };
}

/**
 * Build an isolated `srcDoc` with strict CSP. Never trusts ambient origin state.
 */
export function buildArtifactSrcDoc(
  kind: ArtifactKind,
  content: string,
  frameId: string,
): { srcDoc: string; sandbox: string; fallbackReason?: string } {
  if (kind !== "html") {
    let safeSvg: string;
    if (kind === "mermaid") {
      const rendered = renderMermaidOffline(content);
      if (!rendered.supported)
        return { srcDoc: "", sandbox: "", fallbackReason: rendered.reason };
      safeSvg = rendered.svg;
    } else {
      safeSvg = sanitizeSvgMarkup(content);
    }
    const srcDoc = `<!DOCTYPE html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${STATIC_CSP}"><style>html,body{margin:0;padding:16px;background:Canvas;color:CanvasText;display:flex;align-items:center;justify-content:center;min-height:100%;box-sizing:border-box;}svg{max-width:100%;height:auto;}</style></head><body>${safeSvg}</body></html>`;
    return { srcDoc, sandbox: "" };
  }

  // HTML artifact: sandbox="allow-scripts" ONLY (no allow-same-origin).
  const resizeScript = `<script>(function(){var id=${JSON.stringify(frameId)};function report(){try{var h=Math.max(document.documentElement.scrollHeight||0,document.body?document.body.scrollHeight:0);window.parent.postMessage({type:"aomi:artifact-height",id:id,height:h},"*");}catch(_e){}}window.addEventListener("load",report);if(typeof ResizeObserver!=="undefined"){new ResizeObserver(report).observe(document.documentElement);}setTimeout(report,60);})();</script>`;
  const cspTag = `<meta http-equiv="Content-Security-Policy" content="${HTML_CSP}">`;
  const baseStyle = `<style>*,*::before,*::after{box-sizing:border-box;}body{margin:0;padding:16px;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;color:CanvasText;background:Canvas;line-height:1.5;}</style>`;

  const trimmed = content.trim();
  const isFullDoc =
    /^<!doctype\s+html/i.test(trimmed) || /<html[\s>]/i.test(trimmed);
  let srcDoc: string;
  if (isFullDoc) {
    if (/<head[\s>]/i.test(trimmed)) {
      srcDoc = trimmed.replace(/<head([^>]*)>/i, `<head$1>${cspTag}`);
    } else {
      srcDoc = `${cspTag}${trimmed}`;
    }
    srcDoc = /<\/body>/i.test(srcDoc)
      ? srcDoc.replace(/<\/body>/i, `${resizeScript}</body>`)
      : `${srcDoc}${resizeScript}`;
  } else {
    srcDoc = `<!DOCTYPE html><html><head><meta charset="utf-8">${cspTag}${baseStyle}</head><body>${content}${resizeScript}</body></html>`;
  }

  return { srcDoc, sandbox: "allow-scripts" };
}

export const SandboxedArtifactCard: FC<ArtifactPayload> = ({
  kind,
  content,
  title,
}) => {
  const frameId = useId();
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [view, setView] = useState<"preview" | "code">("preview");
  const [expanded, setExpanded] = useState(false);
  const [copied, setCopied] = useState(false);
  const [frameHeight, setFrameHeight] = useState(DEFAULT_INLINE_HEIGHT);

  const built = useMemo(
    () => buildArtifactSrcDoc(kind, content, frameId),
    [kind, content, frameId],
  );
  const effectiveView = built.fallbackReason ? "code" : view;

  useEffect(() => {
    if (kind !== "html") return;
    const onMessage = (event: MessageEvent) => {
      if (event.source !== iframeRef.current?.contentWindow) return;
      const data = event.data as
        | { type?: unknown; id?: unknown; height?: unknown }
        | undefined;
      if (
        data?.type === "aomi:artifact-height" &&
        data.id === frameId &&
        typeof data.height === "number" &&
        Number.isFinite(data.height)
      ) {
        const clamped = Math.max(
          MIN_INLINE_HEIGHT,
          Math.min(MAX_INLINE_HEIGHT, Math.ceil(data.height) + 4),
        );
        setFrameHeight(clamped);
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [frameId, kind]);

  const handleCopy = () => {
    if (!content) return;
    void navigator.clipboard?.writeText(content).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    });
  };

  const heading = title?.trim() || KIND_LABELS[kind];

  const renderContent = (isModal: boolean) =>
    effectiveView === "preview" ? (
      <iframe
        ref={isModal ? undefined : iframeRef}
        title={heading}
        srcDoc={built.srcDoc}
        sandbox={built.sandbox}
        referrerPolicy="no-referrer"
        className={cn(
          "aui-artifact-iframe block w-full border-0 bg-white",
          isModal ? "h-[72vh] min-h-[420px]" : "",
        )}
        style={isModal ? undefined : { height: `${frameHeight}px` }}
      />
    ) : (
      <pre
        className={cn(
          "aui-artifact-code overflow-auto bg-aomi-bg p-3 font-mono type-meta leading-relaxed text-aomi-fg",
          isModal ? "max-h-[72vh]" : "max-h-96",
        )}
      >
        <code>{content}</code>
      </pre>
    );

  return (
    <div
      data-tier="3-artifact"
      data-artifact-kind={kind}
      className="aui-artifact-card my-2.5 overflow-hidden rounded-card border border-aomi-border bg-aomi-surface"
    >
      <div className="aui-artifact-header flex flex-wrap items-center justify-between gap-2 border-b border-aomi-border bg-aomi-raised px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate font-medium text-aomi-fg type-meta">
            {heading}
          </span>
          <span
            role="status"
            className="inline-flex shrink-0 items-center gap-1 rounded-full border border-aomi-border bg-aomi-surface px-2 py-0.5 type-label font-medium text-aomi-muted"
          >
            <ShieldCheckIcon className="size-3" />
            Sandboxed preview
          </span>
        </div>

        <div className="flex items-center gap-1">
          {!built.fallbackReason && (
            <Segmented<"preview" | "code">
              label="Artifact view mode"
              size="sm"
              value={view}
              onChange={setView}
              options={[
                {
                  value: "preview",
                  label: (
                    <>
                      <EyeIcon className="mr-1 size-3.5" />
                      Preview
                    </>
                  ),
                },
                {
                  value: "code",
                  label: (
                    <>
                      <CodeIcon className="mr-1 size-3.5" />
                      Code
                    </>
                  ),
                },
              ]}
            />
          )}

          <TooltipIconButton
            tooltip="Expand preview"
            aria-label="Expand preview"
            onClick={() => setExpanded(true)}
          >
            <ArrowSquareOutIcon className="size-3.5" />
          </TooltipIconButton>

          <TooltipIconButton
            tooltip={copied ? "Copied" : "Copy source"}
            aria-label="Copy source"
            onClick={handleCopy}
          >
            {copied ? (
              <CheckIcon className="size-3.5" />
            ) : (
              <CopyIcon className="size-3.5" />
            )}
          </TooltipIconButton>
        </div>
      </div>

      {built.fallbackReason && (
        <div className="border-b border-aomi-border bg-aomi-raised px-3 py-1.5 text-aomi-muted type-meta">
          Showing source: {built.fallbackReason}.
        </div>
      )}

      {renderContent(false)}

      <Dialog open={expanded} onOpenChange={setExpanded}>
        <DialogContent className="max-w-4xl gap-3 border-aomi-border bg-aomi-surface p-4 sm:max-w-4xl">
          <DialogHeader className="pr-8">
            <DialogTitle className="flex items-center gap-2 text-aomi-fg type-row font-semibold">
              <span>{heading}</span>
              <span className="inline-flex items-center gap-1 rounded-full border border-aomi-border bg-aomi-raised px-2 py-0.5 type-label font-medium text-aomi-muted">
                <ShieldCheckIcon className="size-3" />
                Sandboxed preview
              </span>
            </DialogTitle>
            <DialogDescription className="text-aomi-muted type-meta">
              Isolated preview with no access to wallets, cookies, or account
              state.
            </DialogDescription>
          </DialogHeader>

          <div className="overflow-hidden rounded-card border border-aomi-border">
            {renderContent(true)}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};

/**
 * `@assistant-ui/react-markdown` language override that turns fenced
 * `html`, `svg`, and `mermaid` code blocks into sandboxed artifact previews.
 */
export const ArtifactCodeBlock: FC<SyntaxHighlighterProps> = ({
  language,
  code,
}) => {
  const kind = normalizeArtifactKind(language);
  if (!kind) {
    return (
      <pre className="aui-md-pre overflow-x-auto rounded-control border border-border/50 bg-muted/30 p-3 type-meta leading-relaxed">
        <code>{code}</code>
      </pre>
    );
  }
  return <SandboxedArtifactCard kind={kind} content={code} />;
};
