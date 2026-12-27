#!/usr/bin/env node
// Design-token guard for Chat (widget, Portal) and Build.
//
// Fails on hand-written values that bypass the token set in
// packages/widget/design-tokens.css and src/themes/default.css: hex and rgb()
// colours, raw text sizes, ad-hoc corners, shadows, layers, durations, token
// opacity variants, lucide-react imports and native selects and
// checkboxes. Documented exceptions live in
// scripts/design-tokens-allowlist.json (path, rules, reason).
//
//   node scripts/check-design-tokens.mjs           check, exit 1 on findings
//   node scripts/check-design-tokens.mjs --stale   also fail on allowlist
//                                                  entries that no longer match
// Rules and how to fix them: packages/widget/DESIGN-TOKENS.md.

import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SCOPES = ["packages/widget/src", "apps/portal/src", "apps/build/src"];
const EXTENSIONS = /\.(?:tsx?|css)$/;
const TESTS =
  /(?:\.(?:test|spec|stories)\.[tj]sx?$)|(?:\/(?:__tests__|test)\/)/;

const RULES = [
  {
    id: "hex",
    fix: "use a colour role (bg-aomi-*, text-aomi-*)",
    pattern: /(?<![&\w/])#[0-9a-fA-F]{3,8}\b/g,
  },
  {
    id: "rgb",
    fix: "use a colour role or a palette token",
    pattern: /\brgba?\(/g,
  },
  {
    id: "text-px",
    fix: "use a type-* role",
    pattern: /\btext-\[[\d.]+(?:px|rem|em)\]/g,
  },
  {
    id: "text-named",
    fix: "use a type-* role",
    pattern: /(?<![-\w])text-(?:xs|sm|base|lg|xl|[2-9]xl)(?![-\w])/g,
  },
  {
    id: "rounded-arbitrary",
    fix: "use rounded-check/chip/control/card/shell/pill",
    pattern: /\brounded-\[/g,
  },
  {
    id: "rounded-bare",
    fix: "use rounded-check/chip/control/card/shell/pill",
    pattern: /(?<![-\w/])rounded(?:-md|-lg)?(?![-\w])/g,
  },
  {
    id: "shadow-arbitrary",
    fix: "use shadow-lift/popover/modal",
    pattern: /\bshadow-\[/g,
  },
  {
    id: "z-arbitrary",
    fix: "use z-window/modal/popover/toast",
    pattern: /\bz-\[/g,
  },
  {
    id: "z-inline",
    fix: "use z-window/modal/popover/toast",
    pattern: /\bzIndex:\s*\d/g,
  },
  {
    id: "duration-arbitrary",
    fix: "use duration-fast/base/slow",
    pattern: /\bduration-\[/g,
  },
  {
    id: "token-opacity",
    fix: "use a tint role (aomi-*-tint, -line, -soft)",
    pattern: /\baomi-[a-z0-9-]+\/(?:\d+|\[)/g,
  },
  {
    id: "lucide",
    fix: "import the glyph from icons/ui-icons (Phosphor)",
    pattern: /["']lucide-react["']/g,
  },
  {
    id: "native-control",
    fix: "use Menu for a dropdown, Check for a checkbox or radio (ui/controls)",
    pattern: /<select\b|\btype="checkbox"/g,
  },
];

const allowlist = JSON.parse(
  readFileSync(join(ROOT, "scripts/design-tokens-allowlist.json"), "utf8"),
).exceptions;
for (const entry of allowlist) {
  if (!entry.path || !entry.rules?.length || !entry.reason?.trim())
    throw new Error(
      `design-tokens-allowlist.json: every entry needs path, rules and reason (${JSON.stringify(entry)})`,
    );
}
const used = new Set();
const allowed = (path, rule) => {
  const entry = allowlist.find(
    (e) =>
      (e.path.endsWith("/") ? path.startsWith(e.path) : path === e.path) &&
      e.rules.includes(rule),
  );
  if (entry) used.add(entry);
  return Boolean(entry);
};

// Blank out comments so prose ("4 rounded squares", "#27272a") never counts.
// Keeps line numbers; `//` only at a line start or after whitespace, so URLs stay.
function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
    .replace(
      /(^|\s)\/\/[^\n]*/g,
      (m, lead) => lead + " ".repeat(m.length - lead.length),
    );
}

function* files(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== "node_modules" && entry.name !== "dist")
        yield* files(path);
    } else if (EXTENSIONS.test(entry.name)) yield path;
  }
}

const findings = [];
for (const scope of SCOPES) {
  for (const file of files(join(ROOT, scope))) {
    const path = relative(ROOT, file);
    if (TESTS.test(path)) continue;
    const lines = stripComments(readFileSync(file, "utf8")).split("\n");
    lines.forEach((line, index) => {
      for (const rule of RULES) {
        for (const match of line.matchAll(rule.pattern)) {
          if (allowed(path, rule.id)) continue;
          findings.push(
            `${path}:${index + 1}  ${rule.id}  "${match[0]}"  → ${rule.fix}`,
          );
        }
      }
    });
  }
}

const stale = process.argv.includes("--stale")
  ? allowlist.filter((entry) => !used.has(entry))
  : [];

if (findings.length || stale.length) {
  if (findings.length) {
    console.error(
      `Design-token guard: ${findings.length} hand-written value(s).\n` +
        findings.join("\n") +
        "\n\nUse the tokens (packages/widget/DESIGN-TOKENS.md), or add a documented" +
        "\nexception with a reason to scripts/design-tokens-allowlist.json.",
    );
  }
  for (const entry of stale)
    console.error(
      `Stale allowlist entry (nothing left to allow): ${entry.path} ${entry.rules.join(",")}`,
    );
  process.exit(1);
}
console.log(
  `Design tokens: no hand-written values (${allowlist.length} documented exceptions).`,
);
