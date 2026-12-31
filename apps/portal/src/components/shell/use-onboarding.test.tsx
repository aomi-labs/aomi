import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { trackOnboarding } from "@aomi-labs/app-kit/analytics";
import { usePortalOnboarding } from "./use-onboarding";

vi.mock("@aomi-labs/app-kit/analytics", () => ({ trackOnboarding: vi.fn() }));

afterEach(() => {
  vi.unstubAllGlobals();
  history.replaceState({}, "", "/");
});

it("only requests public ideas for opted-in guests and clears them after login", async () => {
  history.replaceState({}, "", "/?onboarding=1");
  const suggestions = Array.from({ length: 23 }, (_, i) => ({
    label: String(i),
    prompt: String(i),
  }));
  const fetch = vi.fn(async () =>
    Response.json({
      suggestions,
      expiresAt: new Date(Date.now() + 900000).toISOString(),
    }),
  );
  vi.stubGlobal("fetch", fetch);
  const hook = renderHook(
    ({ guest, signedIn }) => usePortalOnboarding(guest, signedIn),
    { initialProps: { guest: false, signedIn: false } },
  );
  expect(fetch).not.toHaveBeenCalled();
  hook.rerender({ guest: true, signedIn: false });
  await waitFor(() =>
    expect(hook.result.current?.suggestions).toEqual(suggestions),
  );
  expect(fetch).toHaveBeenCalledWith(
    location.origin + "/api/onboarding",
    expect.objectContaining({ credentials: "omit" }),
  );
  act(() => hook.result.current?.refresh());
  expect(hook.result.current?.suggestions).toEqual([
    ...suggestions.slice(3),
    ...suggestions.slice(0, 3),
  ]);
  expect(fetch).toHaveBeenCalledTimes(1);
  hook.rerender({ guest: false, signedIn: true });
  expect(hook.result.current).toBeUndefined();
  hook.unmount();
});

it("keeps the composer available on an expired opening", async () => {
  history.replaceState({}, "", "/?onboarding=1");
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      Response.json({
        suggestions: [{ label: "old", prompt: "old" }],
        expiresAt: new Date(0).toISOString(),
      }),
    ),
  );
  const hook = renderHook(() => usePortalOnboarding(true, false));
  await act(async () => {});
  expect(hook.result.current?.suggestions).toEqual([]);
  hook.unmount();
});

it("quietly tries once more, and replaces a batch when it ends", async () => {
  vi.useFakeTimers();
  try {
    const suggestions = [
      {
        label: "News",
        prompt: "Which way?",
        url: "https://news.example/story",
      },
    ];
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockImplementation(async () =>
        Response.json({
          suggestions,
          expiresAt: new Date(Date.now() + 900_000).toISOString(),
        }),
      );
    vi.stubGlobal("fetch", fetch);
    const hook = renderHook(() => usePortalOnboarding(true, false));
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(hook.result.current).toMatchObject({
      suggestions: [],
      loading: true,
    });
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(hook.result.current).toMatchObject({ suggestions, loading: false });
    // Expired figures leave the page and a fresh batch replaces them.
    await act(() => vi.advanceTimersByTimeAsync(900_000));
    expect(fetch).toHaveBeenCalledTimes(3);
    hook.unmount();
  } finally {
    vi.useRealTimers();
  }
});

it("says after 15 seconds that stories failed, and asks again on request", async () => {
  vi.useFakeTimers();
  try {
    vi.mocked(trackOnboarding).mockClear();
    let answer = () => Promise.resolve(new Response(null, { status: 503 }));
    const fetch = vi.fn(() => answer());
    vi.stubGlobal("fetch", fetch);
    const hook = renderHook(() => usePortalOnboarding(true, false));
    const after = async (ms: number) => {
      await act(() => vi.advanceTimersByTimeAsync(ms));
      return hook.result.current?.loading;
    };
    expect(await after(14_900)).toBe(true);
    expect(await after(200)).toBe(false);
    await after(3_600_000);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(
      vi
        .mocked(trackOnboarding)
        .mock.calls.filter(([event]) => event === "unavailable"),
    ).toHaveLength(1);
    // The next one is only slow. Nothing has failed since.
    let arrive = (_: Response) => {};
    answer = () => new Promise((resolve) => (arrive = resolve));
    act(() => hook.result.current?.refresh());
    expect(await after(14_900)).toBe(true);
    expect(hook.result.current?.slow).toBe(false);
    expect(await after(200)).toBe(true);
    expect(hook.result.current?.slow).toBe(true);
    const suggestions = [{ label: "News", prompt: "Which way?" }];
    arrive(
      Response.json({
        suggestions,
        expiresAt: new Date(Date.now() + 900_000).toISOString(),
      }),
    );
    await after(0);
    expect(hook.result.current).toMatchObject({ suggestions, loading: false });
    hook.unmount();
  } finally {
    vi.useRealTimers();
  }
});
