// The CLI serves intake HTML directly and the gateway bundles its own entry.
export const theme = `
:root {
  color-scheme: light dark;
  --aomi-bg: #faf6ee;
  --aomi-surface: #ffffff;
  --aomi-ink: #1c171d;
  --aomi-muted: #5c5257;
  --aomi-border: #d9d5cf;
  --aomi-accent: #233d69;
  --aomi-accent-soft: #e3edf6;
  --aomi-success: #146344;
  --aomi-warning: #804a08;
  --aomi-danger: #9f2d43;
  --aomi-info: var(--aomi-accent);
  --aomi-font-display: "PT Serif", ui-serif, Georgia, serif;
  --aomi-font-body: "Geist", ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  --aomi-font-mono: "Geist Mono", ui-monospace, SFMono-Regular, Menlo, monospace;
}
.wordmark { color: var(--aomi-accent); font-size: 22px; font-weight: 700; letter-spacing: -0.02em; }
@media (prefers-color-scheme: dark) {
  :root {
    --aomi-bg: #1c171d;
    --aomi-surface: #25222e;
    --aomi-ink: #faf6ee;
    --aomi-muted: #c4b8b8;
    --aomi-border: #514c5c;
    --aomi-accent: #82b5d1;
    --aomi-accent-soft: #273953;
    --aomi-success: #79dbaf;
    --aomi-warning: #f2bf73;
    --aomi-danger: #ff99a6;
  }
  .wordmark { color: var(--aomi-ink); }
}
`;
