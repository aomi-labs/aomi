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
* { box-sizing: border-box; }
body { overflow-wrap: anywhere; margin: 0; background: var(--aomi-bg); color: var(--aomi-ink); font-family: var(--aomi-font-body); }
.brand { display: flex; align-items: baseline; gap: 8px; }
.wordmark-sub { color: var(--aomi-muted); font-size: 15px; }
.eyebrow { text-transform: uppercase; letter-spacing: 0.08em; font-size: 11px; color: var(--aomi-muted); }
.card { background: var(--aomi-surface); border: 1px solid var(--aomi-border); border-radius: 16px; padding: 18px 20px; margin-bottom: 16px; }
.card-title { font-family: var(--aomi-font-display); font-size: 18px; font-weight: 700; line-height: 1.25; margin-bottom: 10px; }
.stage-rail { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 2px; }
.footnote { color: var(--aomi-muted); font-size: 12px; text-align: center; margin-top: 24px; }
:focus-visible { outline: 2px solid var(--aomi-accent); outline-offset: 3px; }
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
