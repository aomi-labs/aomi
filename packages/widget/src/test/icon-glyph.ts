import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";

/** The inner markup of an icon. Phosphor icons carry no class name, so tests tell them apart by shape. */
export function glyph(Icon: ComponentType): string {
  const markup = renderToStaticMarkup(createElement(Icon));
  return markup.slice(markup.indexOf(">") + 1, markup.lastIndexOf("</svg>"));
}

/** Whether `root` is, or contains, an svg drawn as `Icon`. */
export function hasIcon(root: Element | null | undefined, Icon: ComponentType) {
  if (!root) return false;
  const shape = glyph(Icon);
  const svgs = root.matches("svg") ? [root] : [...root.querySelectorAll("svg")];
  return svgs.some((svg) => svg.innerHTML === shape);
}
