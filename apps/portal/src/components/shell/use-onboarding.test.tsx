import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { trackOnboarding } from "@aomi-labs/app-kit/analytics";
import { QUESTIONS, usePortalOnboarding } from "./use-onboarding";

vi.mock("@aomi-labs/app-kit/analytics", () => ({ trackOnboarding: vi.fn() }));

afterEach(() => {
  vi.unstubAllGlobals();
  history.replaceState({}, "", "/");
});

/** The stories on the dial, without the fixed questions between them. */
const storiesOf = (onboarding: ReturnType<typeof usePortalOnboarding>) =>
  onboarding?.suggestions.filter((s) => !QUESTIONS.includes(s));

it("holds the fixed questions at once, then puts one after each story", async () => {
  const [first, second] = QUESTIONS;
  const news = ["A", "B"].map((label) => ({ label, prompt: `${label}?` }));
  let answer = (_: Response) => {};
  vi.stubGlobal("fetch", () => new Promise((resolve) => (answer = resolve)));
  const hook = renderHook(() => usePortalOnboarding(true, false));
  expect(hook.result.current).toMatchObject({
    suggestions: QUESTIONS,
    loading: true,
  });
  await act(async () =>
    answer(
      Response.json({
        suggestions: news,
        expiresAt: new Date(Date.now() + 900_000).toISOString(),
      }),
    ),
  );
  expect(hook.result.current?.suggestions).toEqual(
    [news[0], first, news[1], second, ...QUESTIONS.slice(2)].filter(Boolean),
  );
  hook.unmount();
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
    expect(storiesOf(hook.result.current)).toEqual(suggestions),
  );
  expect(fetch).toHaveBeenCalledWith(
    location.origin + "/api/onboarding?allowStale=1",
    expect.objectContaining({ credentials: "omit" }),
  );
  act(() => hook.result.current?.refresh());
  expect(storiesOf(hook.result.current)).toEqual([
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
  expect(storiesOf(hook.result.current)).toEqual([]);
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
    expect(storiesOf(hook.result.current)).toEqual([]);
    expect(hook.result.current?.loading).toBe(true);
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    expect(storiesOf(hook.result.current)).toEqual(suggestions);
    expect(hook.result.current).toMatchObject({
      loading: false,
      failed: false,
    });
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
    expect(hook.result.current?.failed).toBe(true);
    // The next try runs quietly, and asking again doesn't start it over.
    expect(await after(20_000)).toBe(false);
    act(() => hook.result.current?.refresh());
    expect(await after(0)).toBe(true);
    // That one is only slow. Nothing has failed since.
    expect(await after(14_900)).toBe(true);
    expect(hook.result.current?.slow).toBe(false);
    expect(await after(45_100)).toBe(true);
    expect(hook.result.current?.slow).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(2);
    const suggestions = [{ label: "News", prompt: "Which way?" }];
    answer(
      Response.json({
        suggestions,
        expiresAt: new Date(Date.now() + 900_000).toISOString(),
      }),
    );
    await after(0);
    expect(storiesOf(hook.result.current)).toEqual(suggestions);
    expect(hook.result.current).toMatchObject({
      loading: false,
      failed: false,
    });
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

describe("a batch that ended before the visit", () => {
  const MINUTE = 60_000;
  const batch = (name: string, minutes: number, size = 1) => ({
    suggestions: Array.from({ length: size }, (_, i) => ({
      label: `${name} ${i}`,
      prompt: `${name} ${i}?`,
    })),
    expiresAt: new Date(Date.now() + minutes * MINUTE).toISOString(),
  });
  const old = (minutes = 60, size?: number) =>
    Response.json(batch("Old", minutes, size), {
      headers: { "X-Aomi-Stale": "1" },
    });
  const fresh = (name = "New", minutes = 30) =>
    Response.json(batch(name, minutes));
  const pending = () =>
    new Response(null, { status: 503, headers: { "X-Aomi-Pending": "1" } });
  const failure = () => new Response(null, { status: 503 });

  /** Opens the page. Each request waits until the test answers it. */
  function open() {
    const answers: ((response: Response) => void)[] = [];
    const fetch = vi.fn(
      (_url: string, _init?: RequestInit) =>
        new Promise<Response>((resolve) => answers.push(resolve)),
    );
    vi.stubGlobal("fetch", fetch);
    const hook = renderHook(() => usePortalOnboarding(true, false));
    const wait = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms));
    return {
      hook,
      wait,
      asked: () =>
        fetch.mock.calls.map(([url]) => url.slice(location.origin.length)),
      answer: async (response: Response) => {
        answers.shift()!(response);
        await wait();
      },
      front: () => storiesOf(hook.result.current)?.[0]?.label,
      loading: () => hook.result.current?.loading,
      refresh: () => act(() => hook.result.current?.refresh()),
      advance: () => act(() => hook.result.current?.onAdvance()),
    };
  }
  const PLAIN = "/api/onboarding";
  const STALE = "/api/onboarding?allowStale=1";

  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it.each(["refresh", "advance"] as const)(
    "shows at once, and gives way to the new one on %s only",
    async (leave) => {
      const page = open();
      await page.answer(old(60, 5));
      expect(page.front()).toBe("Old 0");
      expect(page.asked()).toEqual([STALE, PLAIN]);
      await page.answer(fresh());
      await page.wait(5 * MINUTE);
      expect(page.front()).toBe("Old 0");
      page[leave]();
      expect(page.front()).toBe("New 0");
      expect(page.asked()).toHaveLength(2);
      // The new batch ends at its own time.
      await page.wait(25 * MINUTE);
      expect(page.front()).toBeUndefined();
      expect(page.asked()).toEqual([STALE, PLAIN, PLAIN]);
    },
  );

  it("stays as it is when the new request fails", async () => {
    const page = open();
    await page.answer(old());
    const before = page.hook.result.current;
    await page.answer(failure());
    await page.wait(10 * MINUTE);
    expect(page.hook.result.current).toBe(before);
    expect(page.asked()).toHaveLength(2);
  });

  it("keeps up to three cards until the new ones asked for arrive", async () => {
    const page = open();
    await page.answer(old(60, 3));
    // The request already running is the one the visitor now waits for.
    page.refresh();
    expect(page.asked()).toHaveLength(2);
    await page.answer(pending());
    expect(page.front()).toBe("Old 0");
    await page.wait(20_000);
    await page.answer(fresh());
    expect(page.front()).toBe("New 0");
    expect(page.asked()).toEqual([STALE, PLAIN, PLAIN]);
  });

  it("turns more than three old cards and still brings the new ones asked for", async () => {
    const page = open();
    await page.answer(old(60, 5));
    await page.answer(pending());
    page.refresh();
    expect(page.front()).toBe("Old 3");
    expect(page.asked()).toEqual([STALE, PLAIN, PLAIN]);
    await page.answer(failure());
    expect(page.front()).toBe("Old 3");
    await page.wait(20_000);
    await page.answer(fresh());
    expect(page.front()).toBe("New 0");
  });

  it("reports stories unavailable once, at the first real failure", async () => {
    vi.mocked(trackOnboarding).mockClear();
    const reports = () =>
      vi
        .mocked(trackOnboarding)
        .mock.calls.filter(([event]) => event === "unavailable").length;
    const page = open();
    await page.answer(pending());
    expect(reports()).toBe(0);
    for (const response of [failure(), pending(), failure()]) {
      await page.wait(20_000);
      await page.answer(response);
      expect(reports()).toBe(1);
    }
  });

  it("clears up to three current cards and loads when asked for new ones", async () => {
    const page = open();
    await page.answer(fresh("Today"));
    page.refresh();
    expect(page.front()).toBeUndefined();
    expect(page.loading()).toBe(true);
    await page.answer(fresh());
    expect(page.front()).toBe("New 0");
    expect(page.asked()).toEqual([STALE, PLAIN]);
  });

  it("gives way to the new one when it ends, or waits for it", async () => {
    const early = open();
    await early.answer(old(10));
    await early.answer(fresh());
    await early.wait(10 * MINUTE);
    expect(early.front()).toBe("New 0");
    early.hook.unmount();
    const late = open();
    await late.answer(old(10));
    await late.wait(10 * MINUTE);
    expect(late.front()).toBeUndefined();
    expect(late.loading()).toBe(true);
    await late.answer(fresh());
    expect(late.front()).toBe("New 0");
    expect(late.asked()).toEqual([STALE, PLAIN]);
  });

  it("calls running research waiting and a failure failed, on the same retries", async () => {
    const page = open();
    await page.answer(pending());
    await page.wait(19_900);
    expect(page.hook.result.current).toMatchObject({
      loading: true,
      slow: true,
    });
    expect(page.asked()).toHaveLength(1);
    await page.wait(100);
    expect(page.asked()).toEqual([STALE, PLAIN]);
    await page.answer(failure());
    expect(page.loading()).toBe(false);
    await page.wait(20_000);
    await page.answer(pending());
    expect(page.loading()).toBe(true);
    await page.wait(20_000);
    await page.answer(fresh());
    expect(page.front()).toBe("New 0");
  });
});
