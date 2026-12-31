import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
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

it("waits for a batch another visitor started, then shows it", async () => {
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
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    expect(hook.result.current).toMatchObject({ suggestions, loading: false });
    // Expired figures leave the page and a fresh batch replaces them.
    await act(() => vi.advanceTimersByTimeAsync(900_000));
    expect(fetch).toHaveBeenCalledTimes(3);
    hook.unmount();
  } finally {
    vi.useRealTimers();
  }
});

it("says after 15 seconds that stories failed, and goes on trying", async () => {
  vi.useFakeTimers();
  try {
    let answer = (_: Response) => {};
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockImplementation(
        () => new Promise<Response>((resolve) => (answer = resolve)),
      );
    vi.stubGlobal("fetch", fetch);
    const hook = renderHook(() => usePortalOnboarding(true, false));
    const after = async (ms: number) => {
      await act(() => vi.advanceTimersByTimeAsync(ms));
      return hook.result.current?.loading;
    };
    expect(await after(14_900)).toBe(true);
    expect(await after(200)).toBe(false);
    // The next try runs quietly, and asking again doesn't start it over.
    expect(await after(20_000)).toBe(false);
    act(() => hook.result.current?.refresh());
    expect(await after(0)).toBe(true);
    // That one is only slow. Nothing has failed since.
    expect(await after(60_000)).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(2);
    const suggestions = [{ label: "News", prompt: "Which way?" }];
    answer(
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

it("stops asking when no batch arrives and asks again on request", async () => {
  vi.useFakeTimers();
  try {
    const fetch = vi.fn(async () => new Response(null, { status: 503 }));
    vi.stubGlobal("fetch", fetch);
    const hook = renderHook(() => usePortalOnboarding(true, false));
    for (let i = 0; i < 20; i++)
      await act(() => vi.advanceTimersByTimeAsync(20_000));
    // The last try comes after a failed batch stops holding new ones off.
    expect(fetch).toHaveBeenCalledTimes(16);
    expect(hook.result.current?.loading).toBe(false);
    act(() => hook.result.current?.refresh());
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(fetch).toHaveBeenCalledTimes(17);
    hook.unmount();
  } finally {
    vi.useRealTimers();
  }
});
