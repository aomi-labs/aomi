import { AomiLogo } from "@aomi-labs/widget/host-composition";

/** The wordmark with the BUILD chip, as the Portal's product switcher draws it. */
export function BuildLogo() {
  return (
    <span className="flex items-center gap-2">
      {/* Brand mark: the logo scales with its font size (allowed literal). */}
      <AomiLogo className="text-[17px]" />
      <span className="bg-aomi-tag text-aomi-tag-ink rounded-chip type-eyebrow flex h-[17px] items-center px-1.5 leading-none">
        Build
      </span>
    </span>
  );
}
