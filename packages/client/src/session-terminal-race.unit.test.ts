import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AgentApiError,
  AomiApiError,
  AomiClient,
  GuestSignInError,
  Session,
  type Event,
  type EventPage,
  type UserInputAction,
} from "./";

const sessionId = "terminal-race-session";
function page(events: Event[] = [], extra: Partial<EventPage> = {}): EventPage {
  return {
    session_id: sessionId,
    cursor: `cursor-${events.at(-1)?.sequence ?? 2}`,
    events,
    has_more: false,
    ...extra,
  };
}
function meta(sequence: number, turnId = "turn-1") {
  return {
    event_id: `event-${sequence}`,
    sequence,
    turn_id: turnId,
    occurred_at: sequence,
  };
}
function state(
  sequence: number,
  value:
    | "processing"
    | "awaiting_action"
    | "complete"
    | "failed"
    | "interrupted",
  turnId = "turn-1",
): Event {
  return {
    ...meta(sequence, turnId),
    type: "turn_state_changed",
    state: value,
  };
}
function answer(sequence: number, turnId = "turn-1"): Event {
  return {
    ...meta(sequence, turnId),
    type: "message",
    sender: "agent",
    content: "Durable final answer",
    message_key: `${turnId}:response`,
    is_streaming: false,
  };
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}
function setup() {
  const client = new AomiClient({
    baseUrl: "https://controlled-upstream.example",
    fetch: vi.fn(),
  });
  const streams: Array<Parameters<typeof client.agent.stream>[2]> = [];
  vi.spyOn(client.agent, "stream").mockImplementation(
    async (_id, options, frame) => {
      streams.push(frame);
      await new Promise<void>((resolve) =>
        options.signal.addEventListener("abort", () => resolve(), {
          once: true,
        }),
      );
    },
  );
  const start = vi.spyOn(client.agent, "start").mockResolvedValue(
    page(
      [
        {
          ...meta(1),
          type: "message",
          sender: "user",
          message_key: "request-1",
          content: "Explain",
        },
        state(2, "processing"),
      ],
      { started_turn_id: "turn-1" },
    ),
  );
  const interrupt = vi.spyOn(client.agent, "interrupt");
  const session = new Session(client, { sessionId });
  return { session, client, start, interrupt, streams };
}
afterEach(() => vi.useRealTimers());

describe("ClientSession Stop terminal races", () => {
  it.each([
    new AgentApiError(429, "rate_limited", "Too many requests", true),
    new AomiApiError(429, "request_failed", "Too many requests", true),
  ])(
    "ends a rate-limited start without requiring Stop: %s",
    async (failure) => {
      const { session, start, interrupt } = setup();
      start.mockRejectedValueOnce(failure);
      await expect(session.sendAsync("Explain")).rejects.toBe(failure);
      expect(session.getSnapshot()).toMatchObject({
        isSubmitting: false,
        isStartUncertain: false,
      });
      expect(session.getSnapshot().messages).toEqual([]);
      await expect(session.interrupt()).resolves.toBeUndefined();
      expect(interrupt).not.toHaveBeenCalled();
      session.close();
    },
  );
  it("preserves completion when the stream finishes before the Stop response", async () => {
    vi.useFakeTimers();
    const { session, interrupt, streams } = setup();
    const sent = session.send("Explain");
    await vi.advanceTimersByTimeAsync(0);
    const ack = deferred<EventPage>();
    interrupt.mockReturnValue(ack.promise);
    const stopped = session.interrupt();
    expect(session.interrupt()).toBe(stopped);
    await Promise.resolve();
    streams[0]!("page", page([answer(3), state(4, "complete")]));
    await expect(sent).resolves.toMatchObject({
      messages: expect.arrayContaining([answer(3)]),
    });
    ack.resolve(
      page([], {
        cursor: "cursor-4",
        terminal_turn: { turn_id: "turn-1", state: "complete" },
      }),
    );
    await stopped;
    expect(interrupt).toHaveBeenCalledOnce();
    expect(session.getSnapshot()).toMatchObject({
      turnState: "complete",
      isStopping: false,
      isStreaming: false,
    });
    expect(session.getSnapshot().stoppedTurnId).toBeUndefined();
    expect(session.getSnapshot().terminalTurns).toEqual([
      { turnId: "turn-1", state: "complete" },
    ]);
    expect(session.getSnapshot().messages).toContainEqual(answer(3));
    session.close();
  });

  it.each(["complete", "failed"] as const)(
    "preserves %s events instead of treating a legacy stopped-only response as interruption",
    async (outcome) => {
      const { session, interrupt } = setup();
      await session.sendAsync("Explain");
      interrupt.mockResolvedValue(
        page([answer(3), state(4, outcome)], { stopped_turn_id: "turn-1" }),
      );
      await session.interrupt();
      expect(session.getSnapshot()).toMatchObject({
        turnState: outcome,
        isStopping: false,
        isStreaming: false,
      });
      expect(session.getSnapshot().stoppedTurnId).toBeUndefined();
      expect(session.getSnapshot().terminalTurns).toEqual([
        { turnId: "turn-1", state: outcome },
      ]);
      session.close();
    },
  );

  it.each(["complete", "failed"] as const)(
    "drains the final answer after a bounded %s ACK and retains the old scope during a newer run",
    async (outcome) => {
      vi.useFakeTimers();
      const { session, start, interrupt, streams } = setup();
      const sent = session.send("Explain");
      let settled = false;
      void sent.then(() => {
        settled = true;
      });
      await vi.advanceTimersByTimeAsync(0);
      streams[0]!("message", {
        turn_id: "turn-1",
        revision: 1,
        message: {
          sender: "agent",
          message_key: "turn-1:response",
          content: "Provisional text",
        },
      });
      interrupt.mockResolvedValue(
        page([], { terminal_turn: { turn_id: "turn-1", state: outcome } }),
      );
      await session.interrupt();
      expect(settled).toBe(false);
      expect(session.getSnapshot()).toMatchObject({
        turnState: outcome,
        isStopping: false,
        isStreaming: true,
        cursor: "cursor-2",
      });
      expect(session.getSnapshot().stoppedTurnId).toBeUndefined();
      expect(session.getSnapshot().liveMessages?.[0]?.is_streaming).toBe(true);
      expect(session.getSnapshot().events.at(-1)).toEqual(
        state(2, "processing"),
      );
      streams[0]!("page", page([answer(3)]));
      await expect(sent).resolves.toMatchObject({
        messages: expect.arrayContaining([answer(3)]),
      });
      expect(session.getSnapshot().isStreaming).toBe(false);
      start.mockResolvedValueOnce(
        page(
          [
            {
              ...meta(4, "turn-2"),
              type: "message",
              sender: "user",
              message_key: "request-2",
              content: "New question",
            },
            state(5, "processing", "turn-2"),
          ],
          { started_turn_id: "turn-2" },
        ),
      );
      await session.sendAsync("New question");
      expect(session.getSnapshot()).toMatchObject({
        turnId: "turn-2",
        turnState: "processing",
        isStreaming: true,
      });
      expect(session.getSnapshot().terminalTurns).toEqual([
        { turnId: "turn-1", state: outcome },
      ]);
      expect(session.getSnapshot().messages).toContainEqual(answer(3));
      session.close();
    },
  );

  it.each(["pending", "expired", "rejected"] as const)(
    "stops after the question is %s across overlapping stream and interrupt pages",
    async (status) => {
      vi.useFakeTimers();
      const { session, client, interrupt, streams } = setup();
      const pending: UserInputAction = {
        ...meta(7),
        type: "action",
        id: "amount",
        revision: 0,
        state: "pending",
        created_at: 7,
        expires_at: 907,
        result: null,
        request: {
          type: "user_input",
          kind: "options",
          call_id: "size",
          prompt: "How much?",
          options: [{ id: "half", label: "Half" }],
        },
      };
      const history = [
        state(1, "processing"),
        pending,
        state(8, "awaiting_action"),
        answer(9),
      ];
      const resolved: UserInputAction = {
        ...pending,
        ...meta(10),
        revision: 1,
        state: status === "expired" ? "expired" : "rejected",
        result: {
          status: "rejected",
          reason: status === "expired" ? "expired" : "Stopped",
        },
      };
      const poll = vi
        .spyOn(client.agent, "poll")
        .mockResolvedValueOnce(page(history));
      await session.fetchCurrentState();
      await vi.advanceTimersByTimeAsync(0);
      expect(session.actions.pending()).toEqual([pending]);
      const ack = deferred<EventPage>();
      interrupt.mockReturnValue(ack.promise);
      expect(streams).toHaveLength(1);
      if (status === "expired") streams[0]!("page", page([resolved]));
      const stop = session.interrupt();
      await Promise.resolve();
      if (status === "rejected") streams[0]!("page", page([resolved]));
      const full = page([...history, resolved, state(11, "interrupted")], {
        stopped_turn_id: "turn-1",
        terminal_turn: { turn_id: "turn-1", state: "interrupted" },
      });
      ack.resolve(full);
      await expect(stop).resolves.toBeUndefined();
      expect(session.actions.pending()).toEqual([]);
      expect(session.getSnapshot()).toMatchObject({
        turnState: "interrupted",
        isStopping: false,
        isStreaming: false,
        stoppedTurnId: "turn-1",
      });
      poll.mockResolvedValueOnce(full);
      await session.sync();
      expect(
        session.getSnapshot().events.filter((e) => e.type === "action"),
      ).toEqual([resolved]);
      session.close();
    },
  );

  it("rolls back a malformed page after a scoped terminal ACK", async () => {
    const { session, interrupt } = setup();
    await session.sendAsync("Explain");
    interrupt.mockResolvedValue(
      page([{ ...answer(1), event_id: "out-of-order-answer" }], {
        terminal_turn: { turn_id: "turn-1", state: "complete" },
      }),
    );
    await expect(session.interrupt()).rejects.toThrow(
      "not monotonically ordered",
    );
    expect(session.getSnapshot().terminalTurns).toEqual([]);
    expect(session.getSnapshot().stoppedTurnId).toBeUndefined();
    expect(session.getSnapshot()).toMatchObject({
      turnState: "processing",
      isStreaming: true,
      isStopping: false,
    });
    session.close();
  });

  it("rejects a terminal ACK for a different turn without changing the active outcome", async () => {
    const { session, interrupt } = setup();
    await session.sendAsync("Explain");
    interrupt.mockResolvedValue(
      page([], {
        terminal_turn: { turn_id: "different-turn", state: "complete" },
      }),
    );
    await expect(session.interrupt()).rejects.toThrow("turn does not match");
    expect(session.getSnapshot().terminalTurns).toEqual([]);
    expect(session.getSnapshot()).toMatchObject({
      turnState: "processing",
      isStreaming: true,
      isStopping: false,
    });
    session.close();
  });

  it("does not report Stop failure when the pending start is definitively rejected", async () => {
    const { session, start, interrupt } = setup();
    const pending = deferred<EventPage>();
    start.mockReturnValueOnce(pending.promise);
    const sent = session.sendAsync("Explain");
    const rejected = expect(sent).rejects.toThrow("Request rejected");
    const stopped = session.interrupt();
    pending.reject(
      new AgentApiError(422, "invalid_request", "Request rejected", false),
    );
    await rejected;
    await expect(stopped).resolves.toBeUndefined();
    expect(interrupt).not.toHaveBeenCalled();
    expect(session.getSnapshot()).toMatchObject({
      isStopping: false,
      isSubmitting: false,
      error: expect.any(AgentApiError),
    });
    session.close();
  });

  it("ends the send when a loading Agent refuses the start", async () => {
    const { session, start, interrupt } = setup();
    const failure = new AgentApiError(
      503,
      "agent_loading",
      "Agent 7 is loading on this server. Retry shortly.",
      true,
    );
    start.mockRejectedValueOnce(failure);
    await expect(session.sendAsync("Explain")).rejects.toBe(failure);
    expect(session.getSnapshot()).toMatchObject({
      isSubmitting: false,
      isStartUncertain: false,
    });
    expect(session.getSnapshot().messages).toEqual([]);
    await expect(session.interrupt()).resolves.toBeUndefined();
    expect(interrupt).not.toHaveBeenCalled();
    session.close();
  });

  it.each([
    new TypeError("Network response unavailable"),
    new AgentApiError(
      429,
      "request_in_flight",
      "Network response unavailable",
      true,
    ),
    new AgentApiError(
      503,
      "upstream_unavailable",
      "Network response unavailable",
      true,
    ),
    new AgentApiError(
      408,
      "request_timeout",
      "Network response unavailable",
      false,
    ),
  ])(
    "retains the Stop warning for an uncertain pending-start failure: %s",
    async (failure) => {
      const { session, start, interrupt } = setup();
      const pending = deferred<EventPage>();
      start.mockReturnValueOnce(pending.promise);
      const sent = session.sendAsync("Explain");
      const rejected = expect(sent).rejects.toThrow(
        "Network response unavailable",
      );
      const stopped = session.interrupt();
      const warning = expect(stopped).rejects.toThrow(
        "Network response unavailable",
      );
      pending.reject(failure);
      await Promise.all([rejected, warning]);
      expect(interrupt).not.toHaveBeenCalled();
      expect(session.getSnapshot()).toMatchObject({
        isStopping: false,
        isStartUncertain: true,
      });
      session.close();
    },
  );

  it.each([
    new TypeError("Lost start response"),
    new AgentApiError(503, "upstream_unavailable", "Lost start response", true),
    new AgentApiError(408, "request_timeout", "Lost start response", false),
  ])(
    "recovers the exact admitted intent through bounded history after %s",
    async (failure) => {
      const { session, client, start, interrupt } = setup();
      const pending = deferred<EventPage>();
      start.mockReturnValueOnce(pending.promise);
      start.mockResolvedValueOnce(
        page([], { started_turn_id: "owned-turn", has_more: true }),
      );
      const poll = vi
        .spyOn(client.agent, "poll")
        .mockResolvedValueOnce(
          page(
            [answer(1, "previous-turn"), state(2, "complete", "previous-turn")],
            { has_more: true },
          ),
        )
        .mockResolvedValueOnce(page([state(3, "processing", "owned-turn")]));
      interrupt.mockResolvedValue(
        page([], {
          terminal_turn: { turn_id: "owned-turn", state: "interrupted" },
        }),
      );
      const sent = session.sendAsync("Explain");
      const rejected = expect(sent).rejects.toThrow("Lost start response");
      const stopped = session.interrupt();
      expect(session.interrupt()).toBe(stopped);
      await Promise.resolve();
      session.syncRuntimeOptions({
        model: "changed-model",
        clientId: "changed-client",
      });
      pending.reject(failure);
      await rejected;
      await stopped;
      expect(poll).toHaveBeenCalledTimes(2);
      expect(start).toHaveBeenCalledTimes(2);
      const { cursor: _initialCursor, ...initial } = start.mock.calls[0]![0];
      const { cursor: _recoveryCursor, ...recovered } = start.mock.calls[1]![0];
      expect(recovered).toEqual(initial);
      expect(start.mock.calls[1]![1]?.idempotencyKey).toBe(
        start.mock.calls[0]![1]?.idempotencyKey,
      );
      expect(interrupt).toHaveBeenCalledExactlyOnceWith(
        sessionId,
        "owned-turn",
      );
      expect(session.getSnapshot()).toMatchObject({
        isStartUncertain: false,
        isStopping: false,
        stoppedTurnId: "owned-turn",
      });
      session.close();
    },
  );

  it("drops the pending echo when guest sign-in is rate limited before the start", async () => {
    const { session, start } = setup();
    start.mockRejectedValueOnce(
      new GuestSignInError(
        new Response(null, { status: 429, headers: { "retry-after": "5" } }),
        "Aomi guest sign-in failed with HTTP 429",
      ),
    );
    await expect(session.sendAsync("Explain")).rejects.toThrow("HTTP 429");
    expect(session.getSnapshot()).toMatchObject({
      isSubmitting: false,
      isStartUncertain: false,
    });
    expect(session.getSnapshot().pendingUserMessage).toBeUndefined();
    session.close();
  });

  it("clears the optimistic echo when resending the same uncertain request confirms admission", async () => {
    const { session, start } = setup();
    start.mockRejectedValueOnce(new TypeError("Lost start response"));
    await expect(session.sendAsync("Explain")).rejects.toThrow(
      "Lost start response",
    );
    await session.sendAsync("Explain");
    expect(start.mock.calls[1]![1]).toEqual(start.mock.calls[0]![1]);
    expect(session.getSnapshot()).toMatchObject({
      turnId: "turn-1",
      isStartUncertain: false,
    });
    expect(session.getSnapshot().pendingUserMessage).toBeUndefined();
    session.close();
  });

  it.each(["empty history", "missing session"])(
    "releases the running state after %s and reuses the original key on Send",
    async (history) => {
      const { session, client, start, interrupt } = setup();
      start.mockRejectedValueOnce(new TypeError("Lost start response"));
      await expect(session.sendAsync("Explain")).rejects.toThrow(
        "Lost start response",
      );
      const poll = vi.spyOn(client.agent, "poll");
      if (history === "missing session")
        poll.mockRejectedValueOnce(
          new AgentApiError(404, "session_not_found", "No session", false),
        );
      else poll.mockResolvedValueOnce(page([]));
      const stopped = session.interrupt();
      expect(session.interrupt()).toBe(stopped);
      await stopped;
      expect(start).toHaveBeenCalledOnce();
      expect(interrupt).not.toHaveBeenCalled();
      expect(session.getSnapshot()).toMatchObject({
        isStartUncertain: false,
        isStopping: false,
      });
      expect(session.getSnapshot().pendingUserMessage).toBeUndefined();
      await session.interrupt();
      expect(poll).toHaveBeenCalledOnce();
      session.syncRuntimeOptions({
        model: "changed-model",
      });
      await session.sendAsync("Explain");
      expect(start.mock.calls[1]![1]).toEqual(start.mock.calls[0]![1]);
      const { cursor: _initialCursor, ...initial } = start.mock.calls[0]![0];
      const { cursor: _retryCursor, ...retry } = start.mock.calls[1]![0];
      expect(retry).toEqual(initial);
      session.close();
    },
  );

  it.each(["complete", "failed"] as const)(
    "releases uncertainty after bounded %s history without inferring ownership from text",
    async (outcome) => {
      const { session, client, start, interrupt } = setup();
      start.mockRejectedValueOnce(new TypeError("Lost start response"));
      await expect(session.sendAsync("Explain")).rejects.toThrow(
        "Lost start response",
      );
      const canonicalTurn = "unconfirmed-terminal-turn";
      const poll = vi
        .spyOn(client.agent, "poll")
        .mockResolvedValueOnce(
          page(
            [
              {
                ...meta(1, canonicalTurn),
                type: "message",
                sender: "user",
                content: "Explain",
                message_key: "canonical-user",
              },
              state(2, outcome, canonicalTurn),
            ],
            { has_more: true },
          ),
        )
        .mockResolvedValueOnce(page([answer(3, canonicalTurn)]));
      await session.interrupt();
      expect(poll).toHaveBeenCalledTimes(2);
      expect(start).toHaveBeenCalledOnce();
      expect(interrupt).not.toHaveBeenCalled();
      expect(session.getSnapshot()).toMatchObject({
        turnId: canonicalTurn,
        turnState: outcome,
        isStartUncertain: false,
        isStopping: false,
        isStreaming: false,
      });
      expect(session.getSnapshot().pendingUserMessage).toBeUndefined();
      expect(session.getSnapshot().stoppedTurnId).toBeUndefined();
      expect(session.getSnapshot().messages).toContainEqual(
        answer(3, canonicalTurn),
      );
      start.mockResolvedValueOnce(page([], { started_turn_id: "next-turn" }));
      await session.sendAsync("Different request");
      expect(start.mock.calls[1]![1]?.idempotencyKey).not.toBe(
        start.mock.calls[0]![1]?.idempotencyKey,
      );
      session.close();
    },
  );

  it("retains uncertainty when bounded history cannot advance", async () => {
    const { session, client, start, interrupt } = setup();
    const failure = new TypeError("Lost start response");
    start.mockRejectedValueOnce(failure);
    await expect(session.sendAsync("Explain")).rejects.toBe(failure);
    vi.spyOn(client.agent, "poll").mockResolvedValue(
      page([], { has_more: true }),
    );
    await expect(session.interrupt()).rejects.toBe(failure);
    expect(session.getSnapshot().isStartUncertain).toBe(true);
    expect(start).toHaveBeenCalledOnce();
    expect(interrupt).not.toHaveBeenCalled();
    session.close();
  });

  it("keeps an admitted Stop retry scoped after its transport fails", async () => {
    const { session, client, start, interrupt } = setup();
    start.mockRejectedValueOnce(new TypeError("Lost start response"));
    await expect(session.sendAsync("Explain")).rejects.toThrow(
      "Lost start response",
    );
    vi.spyOn(client.agent, "poll").mockResolvedValueOnce(
      page([state(3, "processing", "owned-turn")]),
    );
    start.mockResolvedValueOnce(page([], { started_turn_id: "owned-turn" }));
    interrupt.mockRejectedValueOnce(new Error("Stop transport lost"));
    await expect(session.interrupt()).rejects.toThrow("Stop transport lost");
    expect(session.getSnapshot().isStartUncertain).toBe(true);
    interrupt.mockResolvedValueOnce(
      page([], {
        terminal_turn: { turn_id: "owned-turn", state: "interrupted" },
      }),
    );
    const retried = session.interrupt();
    expect(session.interrupt()).toBe(retried);
    await retried;
    expect(interrupt.mock.calls).toEqual([
      [sessionId, "owned-turn"],
      [sessionId, "owned-turn"],
    ]);
    expect(start).toHaveBeenCalledTimes(2);
    expect(session.getSnapshot().isStartUncertain).toBe(false);
    session.close();
  });

  it("never substitutes an unrelated active turn when exact admission cannot be confirmed", async () => {
    const { session, client, start, interrupt } = setup();
    start.mockRejectedValueOnce(new TypeError("Lost start response"));
    await expect(session.sendAsync("Explain")).rejects.toThrow(
      "Lost start response",
    );
    vi.spyOn(client.agent, "poll").mockResolvedValue(
      page([state(3, "processing", "other-client-turn")]),
    );
    start.mockRejectedValue(
      new AgentApiError(
        409,
        "execution_conflict",
        "Different run active",
        false,
      ),
    );
    await expect(session.interrupt()).rejects.toThrow("Different run active");
    await expect(session.interrupt()).rejects.toThrow("Different run active");
    expect(interrupt).not.toHaveBeenCalled();
    expect(session.getSnapshot()).toMatchObject({
      turnId: "other-client-turn",
      isStartUncertain: true,
    });
    session.close();
  });

  it.each(["branch", "ordinary"] as const)(
    "stops only the original replay identity while a newer %s remains active",
    async (kind) => {
      const { session, client, start, interrupt } = setup();
      start.mockResolvedValueOnce(
        page([answer(3), state(4, "complete")], { started_turn_id: "turn-1" }),
      );
      await session.sendAsync("Previous");
      start.mockRejectedValueOnce(new TypeError("Lost start response"));
      await expect(
        session.sendAsync(
          "Explain",
          kind === "branch" ? { edit: "original-user" } : {},
        ),
      ).rejects.toThrow("Lost start response");
      vi.spyOn(client.agent, "poll").mockResolvedValue(
        page([
          state(5, "complete", "owned-turn"),
          kind === "branch"
            ? ({
                ...meta(6, "newer-turn"),
                type: "branch",
                mode: "edit",
                source_message_key: "newer-user",
                message_key: "newer-user",
                content: "Newer request",
                removed_message_keys: [],
                removed_turn_ids: [],
              } as Event)
            : {
                ...meta(6, "newer-turn"),
                type: "message",
                sender: "user",
                content: "Newer request",
                message_key: "newer-user",
              },
          state(7, "processing", "newer-turn"),
        ]),
      );
      start.mockResolvedValueOnce(page([], { started_turn_id: "owned-turn" }));
      interrupt.mockResolvedValueOnce(
        page([], {
          terminal_turn: { turn_id: "owned-turn", state: "complete" },
        }),
      );
      await session.interrupt();
      expect(interrupt).toHaveBeenCalledExactlyOnceWith(
        sessionId,
        "owned-turn",
      );
      expect(session.getSnapshot()).toMatchObject({
        turnId: "newer-turn",
        turnState: "processing",
        isStreaming: true,
        isStartUncertain: false,
      });
      expect(session.getSnapshot().stoppedTurnId).toBeUndefined();
      session.close();
    },
  );

  it.each(["complete", "failed"] as const)(
    "finishes a bounded %s callback when its canonical final response arrives",
    async (outcome) => {
      vi.useFakeTimers();
      const { session, start, interrupt, streams } = setup();
      const callbackTurn = "broadcast-terminal:owned-batch";
      start.mockResolvedValue(
        page(
          [
            {
              ...meta(1, callbackTurn),
              type: "message",
              sender: "user",
              message_key: "request-1",
              content: "Explain",
            },
            state(2, "processing", callbackTurn),
          ],
          { started_turn_id: callbackTurn },
        ),
      );
      const sent = session.send("Explain");
      await vi.advanceTimersByTimeAsync(0);
      interrupt.mockResolvedValue(
        page([], { terminal_turn: { turn_id: callbackTurn, state: outcome } }),
      );
      await session.interrupt();
      expect(session.getSnapshot()).toMatchObject({
        turnId: callbackTurn,
        turnState: outcome,
        isStreaming: true,
      });
      streams[0]!("page", page([answer(3, callbackTurn)]));
      await expect(sent).resolves.toMatchObject({
        messages: expect.arrayContaining([answer(3, callbackTurn)]),
      });
      expect(session.getSnapshot().isStreaming).toBe(false);
      expect(session.getSnapshot().stoppedTurnId).toBeUndefined();
      session.close();
    },
  );

  it("keeps a newer accepted turn active when an older completion ACK arrives late", async () => {
    vi.useFakeTimers();
    const { session, client, interrupt, streams } = setup();
    const sent = session.send("Explain");
    await vi.advanceTimersByTimeAsync(0);
    const ack = deferred<EventPage>();
    interrupt.mockReturnValueOnce(ack.promise);
    const stopped = session.interrupt();
    await Promise.resolve();
    streams[0]!("page", page([answer(3), state(4, "complete")]));
    await sent;
    const newerEvents: Event[] = [
      {
        ...meta(5, "turn-2"),
        type: "message",
        sender: "user",
        message_key: "request-2",
        content: "New accepted question",
      },
      state(6, "processing", "turn-2"),
    ];
    vi.spyOn(client.agent, "poll").mockResolvedValueOnce(page(newerEvents));
    await session.fetchCurrentState();
    expect(session.getSnapshot()).toMatchObject({
      turnId: "turn-2",
      turnState: "processing",
      isStreaming: true,
    });
    // A trailing canonical answer for the completed old run must still land,
    // without taking ownership from the newer accepted run.
    ack.resolve(
      page([state(4, "complete"), answer(7)], {
        terminal_turn: { turn_id: "turn-1", state: "complete" },
      }),
    );
    await stopped;
    expect(session.getSnapshot()).toMatchObject({
      turnId: "turn-2",
      turnState: "processing",
      isStreaming: true,
      isStopping: false,
    });
    expect(session.getSnapshot().terminalTurns).toEqual([
      { turnId: "turn-1", state: "complete" },
    ]);
    expect(session.getSnapshot().messages).toContainEqual(answer(7));
    session.close();
  });
});

describe("ClientSession merges Start, history and live delivery", () => {
  const user: Event = {
    ...meta(1),
    type: "message",
    sender: "user",
    message_key: "request-1",
    content: "Explain",
  };
  const admitted: Event = {
    ...meta(3),
    type: "commit_admitted",
    operation_id: "one",
    commit_id: "one",
    wait: "approval",
  };
  const waiting = [
    user,
    state(2, "processing"),
    admitted,
    state(4, "awaiting_action"),
  ];
  const callback = "broadcast-terminal:one";
  const nestedWaiting: Event[] = [
    ...waiting,
    state(5, "complete"),
    state(6, "processing", callback),
    {
      ...admitted,
      ...meta(7, callback),
      commit_id: "two",
      operation_id: "two",
      wait: "signature",
    },
    state(8, "awaiting_action", callback),
  ];
  const durable = (events: Event[], extra: Partial<EventPage> = {}) =>
    page(events, { stream_epoch: "first", ...extra });

  it("binds an accepted Start after a faster history page without duplicating its user or rolling back Stop", async () => {
    const { session, start, client } = setup();
    const response = deferred<EventPage>();
    start.mockReturnValueOnce(response.promise);
    const sent = session.sendAsync("Explain");
    await Promise.resolve();
    expect(session.getSnapshot().pendingUserMessage).toBe("Explain");
    vi.spyOn(client.agent, "poll").mockResolvedValueOnce(durable(waiting));
    await session.sync();
    expect(session.getSnapshot().pendingUserMessage).toBeUndefined();
    const seen: string[] = [];
    session.subscribe(() => seen.push(session.getSnapshot().turnState ?? ""));
    response.resolve(
      durable([user, state(2, "processing")], { started_turn_id: "turn-1" }),
    );
    await sent;
    expect(seen).not.toContain("processing");
    expect(session.getSnapshot()).toMatchObject({
      turnId: "turn-1",
      turnState: "awaiting_action",
      isStreaming: true,
      isStartUncertain: false,
      cursor: "cursor-4",
      messages: [user],
      events: waiting,
    });
    expect(session.getSnapshot().pendingUserMessage).toBeUndefined();
    expect(start).toHaveBeenCalledOnce();
    session.close();
  });

  it.each(["pending", "uncertain"])(
    "keeps Stop on a verified callback after a %s Start",
    async (ack) => {
      const { session, start, client, interrupt } = setup();
      const poll = vi
        .spyOn(client.agent, "poll")
        .mockResolvedValueOnce(durable(nestedWaiting));
      if (ack === "pending") {
        const response = deferred<EventPage>();
        start.mockReturnValueOnce(response.promise);
        const sent = session.sendAsync("Explain");
        await Promise.resolve();
        await session.sync();
        response.resolve(durable([user], { started_turn_id: "turn-1" }));
        await sent;
        expect(session.getSnapshot()).toMatchObject({
          turnId: callback,
          turnState: "awaiting_action",
        });
        expect(start).toHaveBeenCalledOnce();
      } else {
        start
          .mockRejectedValueOnce(new TypeError("Lost Start"))
          .mockResolvedValueOnce(durable([], { started_turn_id: "turn-1" }));
        await expect(session.sendAsync("Explain")).rejects.toThrow(
          "Lost Start",
        );
      }
      interrupt.mockResolvedValueOnce(
        durable([state(9, "interrupted", callback)], {
          terminal_turn: { turn_id: callback, state: "interrupted" },
        }),
      );
      await session.interrupt();
      expect(poll).toHaveBeenCalledOnce();
      expect(interrupt).toHaveBeenCalledExactlyOnceWith(sessionId, callback);
      expect(
        new Set(start.mock.calls.map(([, options]) => options?.idempotencyKey))
          .size,
      ).toBe(1);
      expect(session.getSnapshot().isStartUncertain).toBe(false);
      session.close();
    },
  );

  it("does not give a different turn ownership of a same-text optimistic message", async () => {
    const { session, start, client } = setup();
    const response = deferred<EventPage>();
    start.mockReturnValueOnce(response.promise);
    const sent = session.sendAsync("Explain");
    await Promise.resolve();
    const poll = vi
      .spyOn(client.agent, "poll")
      .mockResolvedValueOnce(
        durable([
          { ...user, turn_id: "older", message_key: "different" },
          state(2, "complete", "older"),
        ]),
      );
    await session.fetchCurrentState();
    response.resolve(durable([], { started_turn_id: "turn-1" }));
    await sent;
    expect(session.getSnapshot()).toMatchObject({
      turnId: "turn-1",
      pendingUserMessage: "Explain",
    });
    poll.mockResolvedValueOnce(durable([{ ...user, ...meta(3) }]));
    await session.sync();
    expect(session.getSnapshot().pendingUserMessage).toBeUndefined();
    expect(session.getSnapshot().messages).toHaveLength(2);
    session.close();
  });

  it("keeps historical message ids separate and one durable user echo on mixed pages", async () => {
    const { session, start } = setup();
    const history: Event = {
      ...user,
      event_id: "evt_legacy_6513",
      legacy: true,
      sequence: 6513,
      turn_id: null,
      message_key: "earlier",
      content: "Before this conversation",
    };
    // Pre-ledger rows keep a stable negative position in session copies.
    const legacyCopy = { ...history, sequence: Number.MIN_SAFE_INTEGER + 6512 };
    start.mockResolvedValueOnce(
      durable([history, user, state(2, "processing"), user], {
        started_turn_id: "turn-1",
        cursor: "cursor-2",
      }),
    );
    await session.sendAsync("Explain");
    expect(session.getSnapshot()).toMatchObject({
      events: [legacyCopy, user, state(2, "processing")],
      messages: [legacyCopy, user],
      cursor: "cursor-2",
    });
    expect(session.getSnapshot().pendingUserMessage).toBeUndefined();
    expect(start).toHaveBeenCalledOnce();
    session.close();
  });

  it("repairs a gap from the last contiguous cursor and ignores an in-flight poll after epoch rotation", async () => {
    const { session, start, client } = setup();
    start.mockResolvedValueOnce(durable([user], { started_turn_id: "turn-1" }));
    await session.sendAsync("Explain");
    const stale = deferred<EventPage>();
    const poll = vi
      .spyOn(client.agent, "poll")
      .mockReturnValueOnce(stale.promise)
      .mockResolvedValueOnce(durable([admitted]))
      .mockResolvedValueOnce(durable(waiting.slice(1)))
      .mockResolvedValueOnce(
        durable([state(5, "complete")], { stream_epoch: "rotated" }),
      )
      .mockResolvedValueOnce(
        durable([...waiting, state(5, "complete")], {
          stream_epoch: "rotated",
          cursor: "fresh",
        }),
      );
    const previous = session.sync();
    await session.sync();
    expect(session.getSnapshot().events).toEqual(waiting);
    expect(poll.mock.calls[2]?.[1]).toEqual({ cursor: "cursor-1" });
    await session.sync();
    expect(poll.mock.calls[4]?.[1]?.cursor).toBeUndefined();
    stale.resolve(durable(waiting.slice(1)));
    await previous;
    expect(session.getSnapshot()).toMatchObject({
      cursor: "fresh",
      events: [...waiting, state(5, "complete")],
      turnState: "complete",
    });
    expect(start).toHaveBeenCalledOnce();
    session.close();
  });

  it("does not let an old poll interrupt a cursorless replay in progress", async () => {
    const { session, client, start } = setup();
    start.mockResolvedValueOnce(
      durable(waiting, { started_turn_id: "turn-1" }),
    );
    await session.sendAsync("Explain");
    const previous = deferred<EventPage>();
    const replay = deferred<EventPage>();
    const poll = vi
      .spyOn(client.agent, "poll")
      .mockReturnValueOnce(previous.promise)
      .mockResolvedValueOnce(durable([], { stream_epoch: "fresh" }))
      .mockReturnValueOnce(replay.promise);
    const oldRead = session.sync();
    const newRead = session.sync();
    await vi.waitFor(() => expect(poll).toHaveBeenCalledTimes(3));
    previous.resolve(durable([state(5, "interrupted")]));
    await oldRead;
    expect(session.getSnapshot().turnState).toBe("awaiting_action");
    replay.resolve(
      durable([...waiting, state(5, "complete")], { stream_epoch: "fresh" }),
    );
    await newRead;
    expect(session.getSnapshot().turnState).toBe("complete");
    session.close();
  });

  it("does not reopen an exhausted wallet delivery when its view is missing on reload", async () => {
    const { session, client } = setup();
    vi.spyOn(client.agent, "poll").mockResolvedValueOnce(
      durable([...waiting, state(5, "failed")]),
    );
    await session.fetchCurrentState();
    expect(session.getSnapshot()).toMatchObject({
      turnId: "turn-1",
      turnState: "failed",
      isStreaming: false,
    });
    session.close();
  });

  it("follows a restored prompt through a nested signature without a provider answer between them", async () => {
    vi.useFakeTimers();
    const { session, client, start, streams, interrupt } = setup();
    vi.spyOn(client.agent, "poll").mockResolvedValueOnce(durable(waiting));
    await session.fetchCurrentState();
    await vi.advanceTimersByTimeAsync(0);
    streams[0]!("page", durable([state(5, "complete")]));
    streams[0]!("page", durable(nestedWaiting.slice(5)));
    // A replay, a trailing answer for the parent or an unrelated terminal
    // notification must not supersede the active callback's second prompt.
    streams[0]!(
      "page",
      durable([...nestedWaiting, answer(9), state(10, "complete", "other")]),
    );
    expect(session.getSnapshot()).toMatchObject({
      turnId: callback,
      turnState: "awaiting_action",
      isStreaming: true,
    });
    interrupt.mockResolvedValueOnce(
      durable([state(11, "interrupted", callback)], {
        terminal_turn: { turn_id: callback, state: "interrupted" },
      }),
    );
    await session.interrupt();
    expect(interrupt).toHaveBeenCalledExactlyOnceWith(sessionId, callback);
    expect(session.getSnapshot()).toMatchObject({
      stoppedTurnId: callback,
      isStreaming: false,
    });
    expect(start).not.toHaveBeenCalled();
    session.close();
  });

  it("projects an action reply immediately without moving the durable cursor past other events", async () => {
    const { session, client, start } = setup();
    const pending: UserInputAction = {
      ...meta(2),
      type: "action",
      id: "amount",
      revision: 0,
      state: "pending",
      created_at: 1,
      expires_at: 907,
      result: null,
      request: {
        type: "user_input",
        kind: "options",
        call_id: "size",
        prompt: "Choose",
        options: [{ id: "half", label: "Half" }],
      },
    };
    const resolution: UserInputAction = {
      ...pending,
      ...meta(5),
      revision: 1,
      state: "rejected",
      result: { status: "rejected", reason: "Stop" },
    };
    const wait = state(3, "awaiting_action");
    start.mockResolvedValueOnce(
      durable([user, pending, wait], { started_turn_id: "turn-1" }),
    );
    await session.sendAsync("Explain");
    const respond = vi
      .spyOn(client.agent, "respondToAction")
      .mockResolvedValueOnce(resolution);
    await session.actions.reject("amount", "Stop");
    expect(session.getSnapshot().cursor).toBe("cursor-3");
    // A positioned reply shows at its own sequence before the stream fills
    // the events between it and the pending revision.
    expect(session.getSnapshot().events).toEqual([user, wait, resolution]);
    const resume = state(4, "processing");
    const reply = durable([resume, resolution]);
    vi.spyOn(client.agent, "poll").mockResolvedValue(reply);
    await session.sync();
    await session.sync();
    expect(session.getSnapshot().events).toEqual([
      user,
      wait,
      resume,
      resolution,
    ]);
    expect(respond).toHaveBeenCalledOnce();
    expect(start).toHaveBeenCalledOnce();
    session.close();

    const restored = new Session(client, { sessionId });
    const revisions: number[] = [];
    restored.actions.subscribe(() => {
      const current = restored.actions.get(pending.id);
      if (current) revisions.push(current.revision);
    });
    vi.mocked(client.agent.poll).mockResolvedValueOnce(
      durable([user, pending, wait, resume, resolution]),
    );
    await restored.sync();
    expect(revisions).toEqual([1]);
    expect(respond).toHaveBeenCalledOnce();
    restored.close();
  });
});
