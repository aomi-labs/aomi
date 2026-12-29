import postcss from "postcss";

/** Scope the compiled Tailwind output, including reset, tokens and animation names. */
export function scopePackageCss(root) {
  const names = new Map();
  root.walkAtRules(/keyframes$/, (rule) => {
    const name = rule.params;
    names.set(name, `aomi-widget-${name}`);
    rule.params = names.get(name);
  });
  root.walkRules((rule) => {
    if (rule.parent?.type === "atrule" && /keyframes$/.test(rule.parent.name))
      return;
    // Tailwind v4 keeps nested selectors (also under a variant's @media);
    // their parent has already been scoped.
    if (rule.parent?.type === "rule" || rule.selector.includes("&")) {
      rule.selector = rule.selector
        .replace(
          /:is\(\.dark \*\)/g,
          ":is(.aomi-widget.dark *, .dark .aomi-widget:not(.light) *)",
        )
        // Without layers, the scoped reset (`.aomi-widget *`) outranks the
        // zero-specificity child rules of divide-* and space-*. Keep the
        // parent's specificity so they win.
        .replace(
          /:where\(& > ([^()]*(?:\([^()]*\))?[^()]*)\)/g,
          "& > :where($1)",
        );
      return;
    }
    rule.selectors = rule.selectors.map((selector) => {
      if (
        selector === ".aomi-widget" ||
        selector.startsWith(".aomi-widget:has(")
      )
        return selector;
      if (selector === ":root" || selector === ":host" || selector === "html")
        return ".aomi-widget";
      if (selector === ":root.dark")
        return ".aomi-widget.dark, .dark .aomi-widget:not(.light)";
      if (selector === ".light")
        return ".aomi-widget.light, .light .aomi-widget";
      if (selector === ".dark")
        return ".aomi-widget.dark, .dark .aomi-widget:not(.light)";
      if (selector === "body") return ".aomi-widget";
      return `.aomi-widget ${selector}`;
    });
  });
  // A keyframe name is a whole identifier: `pulse` is not the tail of
  // `status-pulse` or of `var(--aomi-loop-pulse)`.
  const keyframe = names.size
    ? new RegExp(
        `(?<![\\w-])(?:${[...names.keys()]
          .sort((a, b) => b.length - a.length)
          .map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
          .join("|")})(?![\\w-])`,
        "g",
      )
    : null;
  root.walkDecls((decl) => {
    decl.prop = decl.prop.replace(/--tw-/g, "--aomi-tw-");
    decl.value = decl.value.replace(/--tw-/g, "--aomi-tw-");
    if (
      keyframe &&
      (/^animation(-name)?$/.test(decl.prop) ||
        decl.prop.startsWith("--animate-"))
    )
      decl.value = decl.value.replace(keyframe, (name) => names.get(name));
  });
  root.walkAtRules("property", (rule) => {
    rule.params = rule.params.replace(/--tw-/g, "--aomi-tw-");
  });
  // Unlayered host element rules must not outrank our scoped reset and utilities.
  // Without layers only source order is left, so first put each layer's blocks
  // together, in the declared order: a later `base` block stays below utilities.
  const layers = new Map();
  let start;
  root.each((node) => {
    if (node.type !== "atrule" || node.name !== "layer") return;
    for (const name of postcss.list.comma(node.params))
      if (!layers.has(name)) layers.set(name, []);
    if (!node.nodes) return;
    start ??= node;
    layers.get(node.params).push(node);
  });
  if (start) {
    const anchor = postcss.comment({ text: "layers" });
    start.before(anchor);
    anchor.replaceWith(...[...layers.values()].flat());
  }
  root.walkAtRules("layer", (rule) => {
    if (rule.nodes) rule.replaceWith(...rule.nodes);
    else rule.remove();
  });
  root.walkComments((comment) => comment.remove());
  // Explicit host text rules otherwise beat inheritance inside the widget.
  // Keep this below our element rules and utilities in specificity, and ahead
  // of them in source order, so existing widget typography keeps its values.
  root.prepend({
    selector: ".aomi-widget :where(*), .aomi-widget [contenteditable]",
    nodes: ["font-family", "font-size", "line-height", "color"].map((prop) => ({
      prop,
      value: "inherit",
    })),
  });
  root.prepend({
    selector: ".aomi-widget",
    nodes: [{ prop: "font-size", value: "1rem" }],
  });
}
