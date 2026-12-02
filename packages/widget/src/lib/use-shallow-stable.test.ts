import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useShallowStable } from "./use-shallow-stable";

describe("useShallowStable", () => {
  it("keeps the first object while later literals have the same entries", () => {
    const routing = { defaultAgent: "aomi/main" };
    const first = { hideNetwork: true, routing };
    const { result, rerender } = renderHook(
      ({ value }) => useShallowStable(value),
      { initialProps: { value: first as object | undefined } },
    );
    rerender({ value: { hideNetwork: true, routing } });
    expect(result.current).toBe(first);

    const changed = { hideNetwork: false, routing };
    rerender({ value: changed });
    expect(result.current).toBe(changed);

    const nested = { hideNetwork: false, routing: { ...routing } };
    rerender({ value: nested });
    expect(result.current).toBe(nested);

    rerender({ value: { hideNetwork: false } });
    expect(result.current).toEqual({ hideNetwork: false });

    rerender({ value: undefined });
    expect(result.current).toBeUndefined();
  });
});
