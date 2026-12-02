import { useRef } from "react";

/**
 * The previous object while the next one has the same own entries. Hosts pass
 * object literals as props; this keeps a context built from them unchanged.
 */
export function useShallowStable<T extends object | undefined>(value: T): T {
  const stable = useRef(value);
  const previous = stable.current;
  const same =
    previous === value ||
    (previous !== undefined &&
      value !== undefined &&
      Object.keys(previous).length === Object.keys(value).length &&
      Object.entries(value).every(
        ([key, entry]) =>
          Object.hasOwn(previous, key) &&
          Object.is((previous as Record<string, unknown>)[key], entry),
      ));
  if (!same) stable.current = value;
  return stable.current;
}
