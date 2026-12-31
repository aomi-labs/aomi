import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Onboarding } from "@/frame/onboarding";
import { onDial, useCalmDial } from "./opening-stories";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const page = (labels: string[], loading = false): Onboarding => ({
  suggestions: labels.map((label) => ({ label, prompt: `${label}?` })),
  loading,
  refresh: vi.fn(),
  onAdvance: vi.fn(),
  onInvite: vi.fn(),
});
const front = (onboarding: Onboarding) =>
  onDial(onboarding.suggestions)[0]!.prompt;

it("fills the dial with the starters until stories arrive", () => {
  const { result, rerender } = renderHook(useCalmDial, {
    initialProps: page([], true),
  });
  expect(onDial(result.current.onboarding.suggestions)).toHaveLength(4);
  expect(front(result.current.onboarding)).toBe("Can I try a small perp?");
  rerender(page(["News"]));
  expect(front(result.current.onboarding)).toBe("News?");
});

it("changes the stories only once the dial rests", () => {
  const { result, rerender } = renderHook(useCalmDial, {
    initialProps: page(["Old"]),
  });
  act(() => result.current.turned());
  act(() => vi.advanceTimersByTime(1000));
  act(() => result.current.turned());
  rerender(page([], true));
  act(() => vi.advanceTimersByTime(1000));
  expect(front(result.current.onboarding)).toBe("Old?");
  act(() => vi.advanceTimersByTime(600));
  expect(front(result.current.onboarding)).toBe("Can I try a small perp?");
  expect(result.current.onboarding.loading).toBe(true);
});

it("shows at once that a retry is running, even while the dial turns", () => {
  const { result, rerender } = renderHook(useCalmDial, {
    initialProps: page([]),
  });
  act(() => result.current.turned());
  rerender(page([], true));
  expect(result.current.onboarding.loading).toBe(true);
});
