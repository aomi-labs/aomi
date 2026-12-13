"use client";

import { cn } from "@/lib/cn";
import type { SyntaxHighlighterProps } from "@assistant-ui/react-markdown";
import {
  type FC,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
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
  return LANGUAGE_TO_KIND[language.trim().toLowerCase()] ?? null;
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

function parseFlowNodeToken(raw: string): FlowNode | null {
  const token = raw.trim().replace(/;$/, "").trim();
  if (!token) return null;
  const patterns: Array<{
    regex: RegExp;
    shape: FlowNode["shape"];
  }> = [
    { regex: /^([A-Za-z0-9_-]+)\(\((.+)\)\)$/, shape: "circle" },
    { regex: /^([A-Za-z0-9_-]+)\(\[(.+)\]\)$/, shape: "round" },
    { regex: /^([A-Za-z0-9_-]+)\{\{(.+)\}\}$/, shape: "diamond" },
    { regex: /^([A-Za-z0-9_-]+)\{(.+)\}$/, shape: "diamond" },
    { regex: /^([A-Za-z0-9_-]+)\[\((.+)\)\]$/, shape: "rect" },
    { regex: /^([A-Za-z0-9_-]+)\[\[(.+)\]\]$/, shape: "rect" },
    { regex: /^([A-Za-z0-9_-]+)\((.+)\)$/, shape: "round" },
    { regex: /^([A-Za-z0-9_-]+)\[(.+)\]$/, shape: "rect" },
    { regex: /^([A-Za-z0-9_-]+)$/, shape: "rect" },
  ];
  for (const { regex, shape } of patterns) {
    const match = token.match(regex);
    if (match) {
      const id = match[1];
      const rawLabel = (match[2] ?? id).trim().replace(/^["']|["']$/g, "");
      return { id, label: rawLabel || id, shape };
    }
  }
  return null;
}

type ParsedConnector = {
  start: number;
  end: number;
  label?: string;
  dashed: boolean;
};

/**
 * Find the next Mermaid flowchart edge operator in `text` starting at `fromIndex`,
 * ignoring text inside node label brackets (`[]`, `()`, `{}`).
 */
function findNextFlowConnector(
  text: string,
  fromIndex: number,
): ParsedConnector | null {
  const connectorPatterns: Array<{
    regex: RegExp;
    dashed: boolean;
    labelGroup?: number;
  }> = [
    // Dotted inline-labeled arrows: `-. rejected .->` or `-. note .-`
    { regex: /^-\.\s+([^.\r\n]+?)\s+\.(?:->|-)/, dashed: true, labelGroup: 1 },
    // Solid inline-labeled arrows: `-- yes -->` or `-- note ---`
    { regex: /^--\s+([^-\r\n]+?)\s+(?:-->|---)/, dashed: false, labelGroup: 1 },
    // Thick inline-labeled arrows: `== fast ==>` or `== note ===`
    { regex: /^==\s+([^=\r\n]+?)\s+(?:==>|===)/, dashed: false, labelGroup: 1 },
    // Standard arrows with optional pipe label: `-->|label|`, `-.->|label|`, `==>|label|`, `---|label|`
    { regex: /^(-\.->|-\.-)\s*(?:\|([^|]+)\|)?/, dashed: true, labelGroup: 2 },
    { regex: /^(-->|==>|---|<-->|~~~)\s*(?:\|([^|]+)\|)?/, dashed: false, labelGroup: 2 },
  ];

  let bracketDepth = 0;
  let parenDepth = 0;
  let braceDepth = 0;
  let inQuotes: '"' | "'" | null = null;

  for (let i = fromIndex; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === inQuotes) inQuotes = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      inQuotes = ch;
      continue;
    }
    if (ch === "[") {
      bracketDepth++;
      continue;
    }
    if (ch === "]") {
      bracketDepth = Math.max(0, bracketDepth - 1);
      continue;
    }
    if (ch === "(") {
      parenDepth++;
      continue;
    }
    if (ch === ")") {
      parenDepth = Math.max(0, parenDepth - 1);
      continue;
    }
    if (ch === "{") {
      braceDepth++;
      continue;
    }
    if (ch === "}") {
      braceDepth = Math.max(0, braceDepth - 1);
      continue;
    }
    if (bracketDepth > 0 || parenDepth > 0 || braceDepth > 0) continue;

    if (ch !== "-" && ch !== "=" && ch !== "<" && ch !== "~") continue;
    const slice = text.slice(i);
    for (const { regex, dashed, labelGroup } of connectorPatterns) {
      const match = slice.match(regex);
      if (match) {
        const rawLabel = labelGroup ? match[labelGroup] : undefined;
        return {
          start: i,
          end: i + match[0].length,
          label: rawLabel?.trim() || undefined,
          dashed,
        };
      }
    }
  }
  return null;
}

function parseFlowEdgeChain(
  line: string,
): { nodes: FlowNode[]; edges: FlowEdge[] } | null {
  const cleaned = line.trim().replace(/;$/, "").trim();
  const connectors: ParsedConnector[] = [];
  let cursor = 0;
  while (cursor < cleaned.length) {
    const next = findNextFlowConnector(cleaned, cursor);
    if (!next) break;
    connectors.push(next);
    cursor = next.end;
  }
  if (connectors.length === 0) return null;

  const nodeSegments: string[] = [];
  let segStart = 0;
  for (const conn of connectors) {
    nodeSegments.push(cleaned.slice(segStart, conn.start));
    segStart = conn.end;
  }
  nodeSegments.push(cleaned.slice(segStart));

  const parsedNodes: FlowNode[] = [];
  for (const seg of nodeSegments) {
    const node = parseFlowNodeToken(seg);
    if (!node) return null;
    parsedNodes.push(node);
  }

  const parsedEdges: FlowEdge[] = [];
  for (let i = 0; i < connectors.length; i++) {
    parsedEdges.push({
      from: parsedNodes[i].id,
      to: parsedNodes[i + 1].id,
      label: connectors[i].label,
      dashed: connectors[i].dashed,
    });
  }
  return { nodes: parsedNodes, edges: parsedEdges };
}

function renderFlowchartSvg(
  lines: string[],
  direction: string,
): MermaidRenderResult {
  const nodes = new Map<string, FlowNode>();
  const order: string[] = [];
  const edges: FlowEdge[] = [];

  const registerNode = (node: FlowNode) => {
    const existing = nodes.get(node.id);
    if (!existing) {
      nodes.set(node.id, node);
      order.push(node.id);
    } else if (existing.label === existing.id && node.label !== node.id) {
      nodes.set(node.id, node);
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trim().replace(/;$/, "").trim();
    if (
      !line ||
      line.startsWith("%%") ||
      /^(?:subgraph|end|classDef|class|style|linkStyle|click|direction)\b/i.test(
        line,
      )
    ) {
      continue;
    }
    const chain = parseFlowEdgeChain(line);
    if (chain) {
      for (const node of chain.nodes) registerNode(node);
      for (const edge of chain.edges) edges.push(edge);
      continue;
    }
    const standalone = parseFlowNodeToken(line);
    if (standalone) {
      registerNode(standalone);
      continue;
    }
    return {
      supported: false,
      reason: `Unsupported Mermaid flowchart statement: "${line.slice(0, 60)}"`,
    };
  }

  if (order.length === 0) {
    return { supported: false, reason: "No diagram nodes found" };
  }

  // Assign topological layers via BFS from roots.
  const incoming = new Map<string, number>();
  const outgoing = new Map<string, string[]>();
  for (const id of order) {
    incoming.set(id, 0);
    outgoing.set(id, []);
  }
  for (const edge of edges) {
    outgoing.get(edge.from)?.push(edge.to);
    incoming.set(edge.to, (incoming.get(edge.to) ?? 0) + 1);
  }

  const layer = new Map<string, number>();
  const queue = order.filter((id) => (incoming.get(id) ?? 0) === 0);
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
  for (const id of order) {
    if (!layer.has(id)) layer.set(id, 0);
  }

  const buckets = new Map<number, string[]>();
  for (const id of order) {
    const l = layer.get(id) ?? 0;
    const list = buckets.get(l) ?? [];
    list.push(id);
    buckets.set(l, list);
  }

  const horizontal = direction === "LR" || direction === "RL";
  const nodeW = 156;
  const nodeH = 44;
  const gapX = horizontal ? 64 : 28;
  const gapY = horizontal ? 24 : 56;
  const pad = 24;

  const coords = new Map<string, { x: number; y: number }>();
  const sortedLayers = [...buckets.keys()].sort((a, b) => a - b);
  let maxRight = 0;
  let maxBottom = 0;

  for (const l of sortedLayers) {
    const bucket = buckets.get(l) ?? [];
    bucket.forEach((id, idx) => {
      const x = horizontal ? pad + l * (nodeW + gapX) : pad + idx * (nodeW + gapX);
      const y = horizontal ? pad + idx * (nodeH + gapY) : pad + l * (nodeH + gapY);
      coords.set(id, { x, y });
      maxRight = Math.max(maxRight, x + nodeW);
      maxBottom = Math.max(maxBottom, y + nodeH);
    });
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
        ? `<rect x="${midX - Math.min(72, edge.label.length * 3.5 + 8)}" y="${midY - 9}" width="${Math.min(144, edge.label.length * 7 + 16)}" height="18" rx="4" fill="#ffffff" stroke="#e5e7eb" /><text x="${midX}" y="${midY + 3.5}" text-anchor="middle" font-size="10.5" fill="#4b5563">${escapeHtml(edge.label)}</text>`
        : "";
      return `<path d="${path}" fill="none" stroke="#6b7280" stroke-width="1.5"${dash} marker-end="url(#aomi-m-arrow)" />${labelEl}`;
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
        shapeEl = `<polygon points="${cx},${pos.y - 4} ${pos.x + nodeW},${cy} ${cx},${pos.y + nodeH + 4} ${pos.x},${cy}" fill="#f9fafb" stroke="#374151" stroke-width="1.3" />`;
      } else if (node.shape === "circle") {
        shapeEl = `<rect x="${pos.x}" y="${pos.y}" width="${nodeW}" height="${nodeH}" rx="${nodeH / 2}" fill="#f9fafb" stroke="#374151" stroke-width="1.3" />`;
      } else {
        const rx = node.shape === "round" ? 18 : 8;
        shapeEl = `<rect x="${pos.x}" y="${pos.y}" width="${nodeW}" height="${nodeH}" rx="${rx}" fill="#f9fafb" stroke="#374151" stroke-width="1.3" />`;
      }
      return `${shapeEl}<text x="${cx}" y="${cy + 4}" text-anchor="middle" font-size="12" font-weight="600" fill="#111827">${label}</text>`;
    })
    .join("");

  return {
    supported: true,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" style="max-width:100%;height:auto;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;">
  <defs>
    <marker id="aomi-m-arrow" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill="#6b7280" />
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

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (
      !line ||
      line.startsWith("%%") ||
      /^(?:autonumber|title|activate|deactivate|Note\b)/i.test(line)
    ) {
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
      return `<rect x="${x - 56}" y="${topY}" width="112" height="${headerH}" rx="7" fill="#f9fafb" stroke="#374151" stroke-width="1.3" />
      <text x="${x}" y="${topY + 21}" text-anchor="middle" font-size="12" font-weight="600" fill="#111827">${escapeHtml(p)}</text>
      <line x1="${x}" y1="${topY + headerH}" x2="${x}" y2="${height - 16}" stroke="#d1d5db" stroke-dasharray="4 4" />`;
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
      return `<line x1="${x1}" y1="${y}" x2="${x2}" y2="${y}" stroke="#374151" stroke-width="1.4"${dash} marker-end="url(#aomi-s-arrow)" />
      <text x="${midX}" y="${y - 7}" text-anchor="middle" font-size="11" fill="#374151">${label}</text>`;
    })
    .join("");

  return {
    supported: true,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" style="max-width:100%;height:auto;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;">
  <defs>
    <marker id="aomi-s-arrow" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill="#374151" />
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
  if (kind === "svg") {
    const safeSvg = sanitizeSvgMarkup(content);
    const srcDoc = `<!DOCTYPE html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${STATIC_CSP}"><style>html,body{margin:0;padding:16px;background:#ffffff;color:#111827;display:flex;align-items:center;justify-content:center;min-height:100%;box-sizing:border-box;}svg{max-width:100%;height:auto;}</style></head><body>${safeSvg}</body></html>`;
    return { srcDoc, sandbox: "" };
  }

  if (kind === "mermaid") {
    const rendered = renderMermaidOffline(content);
    if (!rendered.supported) {
      return {
        srcDoc: "",
        sandbox: "",
        fallbackReason: rendered.reason,
      };
    }
    const srcDoc = `<!DOCTYPE html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${STATIC_CSP}"><style>html,body{margin:0;padding:16px;background:#ffffff;color:#111827;display:flex;align-items:center;justify-content:center;min-height:100%;box-sizing:border-box;}svg{max-width:100%;height:auto;}</style></head><body>${rendered.svg}</body></html>`;
    return { srcDoc, sandbox: "" };
  }

  // HTML artifact: sandbox="allow-scripts" ONLY (no allow-same-origin).
  const resizeScript = `<script>(function(){var id=${JSON.stringify(frameId)};function report(){try{var h=Math.max(document.documentElement.scrollHeight||0,document.body?document.body.scrollHeight:0);window.parent.postMessage({type:"aomi:artifact-height",id:id,height:h},"*");}catch(_e){}}window.addEventListener("load",report);if(typeof ResizeObserver!=="undefined"){new ResizeObserver(report).observe(document.documentElement);}setTimeout(report,60);})();</script>`;
  const cspTag = `<meta http-equiv="Content-Security-Policy" content="${HTML_CSP}">`;
  const baseStyle = `<style>*,*::before,*::after{box-sizing:border-box;}body{margin:0;padding:16px;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;color:#111827;background:#ffffff;line-height:1.5;}</style>`;

  const trimmed = content.trim();
  const isFullDoc = /^<!doctype\s+html/i.test(trimmed) || /<html[\s>]/i.test(trimmed);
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

export type SandboxedArtifactCardProps = {
  kind: ArtifactKind;
  content: string;
  title?: string;
  defaultView?: "preview" | "code";
  className?: string;
};

export const SandboxedArtifactCard: FC<SandboxedArtifactCardProps> = ({
  kind,
  content,
  title,
  defaultView = "preview",
  className,
}) => {
  const frameId = useId();
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [view, setView] = useState<"preview" | "code">(defaultView);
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

  const handleCopy = useCallback(() => {
    if (!content) return;
    void navigator.clipboard?.writeText(content).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    });
  }, [content]);

  const heading = title?.trim() || KIND_LABELS[kind];

  const renderCanvas = (isModal: boolean) => (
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
  );

  const renderSource = (isModal: boolean) => (
    <pre
      className={cn(
        "aui-artifact-code overflow-auto bg-aomi-bg/40 p-3 font-mono type-meta leading-relaxed text-aomi-fg",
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
      className={cn(
        "aui-artifact-card my-2.5 overflow-hidden rounded-card border border-aomi-border bg-aomi-surface",
        className,
      )}
    >
      <div className="aui-artifact-header flex flex-wrap items-center justify-between gap-2 border-b border-aomi-border bg-aomi-raised px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate font-medium text-aomi-fg type-meta">
            {heading}
          </span>
          <span
            role="status"
            className="inline-flex shrink-0 items-center gap-1 rounded-full border border-aomi-border bg-aomi-surface px-2 py-0.5 text-[10px] font-medium text-aomi-muted"
          >
            <ShieldCheckIcon className="size-3" />
            Sandboxed preview
          </span>
        </div>

        <div className="flex items-center gap-1">
          {!built.fallbackReason && (
            <div
              role="group"
              aria-label="Artifact view mode"
              className="inline-flex items-center rounded-control border border-aomi-border bg-aomi-surface p-0.5"
            >
              <button
                type="button"
                aria-pressed={effectiveView === "preview"}
                onClick={() => setView("preview")}
                className={cn(
                  "inline-flex items-center gap-1 rounded-[5px] px-2 py-0.5 type-meta transition-colors",
                  effectiveView === "preview"
                    ? "bg-aomi-fg text-aomi-bg font-medium"
                    : "text-aomi-muted hover:text-aomi-fg",
                )}
              >
                <EyeIcon className="size-3.5" />
                Preview
              </button>
              <button
                type="button"
                aria-pressed={effectiveView === "code"}
                onClick={() => setView("code")}
                className={cn(
                  "inline-flex items-center gap-1 rounded-[5px] px-2 py-0.5 type-meta transition-colors",
                  effectiveView === "code"
                    ? "bg-aomi-fg text-aomi-bg font-medium"
                    : "text-aomi-muted hover:text-aomi-fg",
                )}
              >
                <CodeIcon className="size-3.5" />
                Code
              </button>
            </div>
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
        <div className="border-b border-aomi-border bg-aomi-raised/60 px-3 py-1.5 text-aomi-muted type-meta">
          Showing source: {built.fallbackReason}.
        </div>
      )}

      {effectiveView === "preview" ? renderCanvas(false) : renderSource(false)}

      <Dialog open={expanded} onOpenChange={setExpanded}>
        <DialogContent className="max-w-4xl gap-3 border-aomi-border bg-aomi-surface p-4 sm:max-w-4xl">
          <DialogHeader className="pr-8">
            <DialogTitle className="flex items-center gap-2 text-aomi-fg type-row font-semibold">
              <span>{heading}</span>
              <span className="inline-flex items-center gap-1 rounded-full border border-aomi-border bg-aomi-raised px-2 py-0.5 text-[10px] font-medium text-aomi-muted">
                <ShieldCheckIcon className="size-3" />
                Sandboxed preview
              </span>
            </DialogTitle>
            <DialogDescription className="text-aomi-muted type-meta">
              Isolated preview with no access to wallets, cookies, or account state.
            </DialogDescription>
          </DialogHeader>

          <div className="overflow-hidden rounded-card border border-aomi-border">
            {effectiveView === "preview"
              ? renderCanvas(true)
              : renderSource(true)}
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
      <pre className="aui-md-pre overflow-x-auto rounded-lg border border-border/50 bg-muted/30 p-3 type-meta leading-relaxed">
        <code>{code}</code>
      </pre>
    );
  }
  return <SandboxedArtifactCard kind={kind} content={code} />;
};
