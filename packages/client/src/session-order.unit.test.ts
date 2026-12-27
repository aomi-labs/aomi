import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import {
  AgentApiError,
  AomiClient,
  Session,
  type Event,
  type EventPage,
  type UserInputAction,
} from "./";

const sessionId = "ordering";
const turnId = "fresh";

function page(events: Event[], extra: Partial<EventPage> = {}): EventPage {
  return {
    session_id: sessionId,
    events,
    cursor: `cursor-${events.at(-1)?.sequence}`,
    has_more: false,
    ...extra,
  };
}

function meta(sequence: number) {
  return {
    event_id: `evt_stream_${sequence}`,
    sequence,
    turn_id: turnId,
    occurred_at: sequence,
  };
}

function state(
  sequence: number,
  state: "processing" | "interrupted" | "complete" = "processing",
): Event {
  return { ...meta(sequence), type: "turn_state_changed", state };
}

function prompt(sequence: number, content = "New question") {
  return {
    ...meta(sequence),
    type: "message",
    sender: "user",
    message_key: `${turnId}:prompt`,
    content,
  } as const;
}

function legacy(sequence: number) {
  return {
    ...prompt(sequence, "Earlier question"),
    event_id: `evt_legacy_${sequence}`,
    turn_id: null,
    message_key: `legacy:${sequence}`,
  } as const;
}

function expectOrdered(events: readonly Event[], wire: readonly Event[]) {
  expect(events).toHaveLength(wire.length);
  events.forEach((event, index) => {
    const original = wire[index]!;
    if (index)
      expect(event.sequence).toBeGreaterThan(events[index - 1]!.sequence);
    if (original.event_id.startsWith("evt_legacy_")) {
      expect(event.sequence).toBeLessThan(0);
      expect(Number.isSafeInteger(event.sequence)).toBe(true);
      expect({ ...event, sequence: original.sequence }).toEqual(original);
    } else expect(event).toEqual(original);
  });
}

// The action result endpoint returns these nine keys, without EventMeta.
const answer = {
  type: "action",
  id: "amount",
  turn_id: turnId,
  revision: 1,
  state: "completed",
  created_at: 2,
  expires_at: null,
  request: {
    type: "user_input",
    kind: "options",
    call_id: "size",
    prompt: "How much?",
    options: [{ id: "half", label: "Half" }],
  },
  result: { status: "user_input", value: { selected: "half" } },
} satisfies Omit<UserInputAction, "event_id" | "sequence" | "occurred_at">;

const question: UserInputAction = {
  ...answer,
  ...meta(2),
  revision: 0,
  state: "pending",
  result: null,
};

function resolved(sequence: number, revision = 1): UserInputAction {
  return { ...answer, ...meta(sequence), revision };
}

function setup() {
  vi.useFakeTimers();
  const fetch = vi.fn<typeof globalThis.fetch>();
  const client = new AomiClient({
    baseUrl: "https://offline.invalid",
    guest: false,
    fetch,
  });
  const session = new Session(client, { sessionId });
  onTestFinished(() => session.close());
  const poll = vi.spyOn(client.agent, "poll");
  const stream = vi
    .spyOn(client.agent, "stream")
    .mockImplementation(async (_id, options) => {
      await new Promise<void>((resolve) =>
        options.signal.addEventListener("abort", () => resolve(), {
          once: true,
        }),
      );
    });
  const read = (...events: Event[]) => {
    poll.mockResolvedValueOnce(page(events));
    return session.sync();
  };
  return {
    session,
    read,
    poll,
    stream,
    fetch,
    snapshot: session.getSnapshot,
    start: vi.spyOn(client.agent, "start"),
    interrupt: vi.spyOn(client.agent, "interrupt"),
    respond: vi.spyOn(client.agent, "respondToAction"),
    submit: () => session.actions.submitResult(question.id, answer.result),
  };
}

afterEach(() => vi.useRealTimers());

describe("ClientSession event page boundaries", () => {
  it("rejects a bad suffix before publishing a commit, wallet, action or event and accepts a clean retry", async () => {
    const { session, read, poll, snapshot } = setup();
    const commit = vi.spyOn(session.commits, "ingest");
    const startPage = await read(state(1));
    const before = snapshot();
    const update = page(
      [question, prompt(3), { ...state(1), event_id: "other" }],
      {
        active_wallet: { evm: "w_2" },
        commits: [
          {
            version: 1,
            commit_id: "cmt",
            thread_id: sessionId,
            stage_id: "svm:1",
            chain_family: "svm",
            chain_ref: "localnet",
            signer: "payer",
            broadcaster: "wallet",
            state: "needs_signature",
            transaction_id: null,
            failure_code: null,
            batch: null,
            review: null,
            wallet_attempt: null,
            action: {
              kind: "sign",
              payload: {
                kind: "svm_transaction",
                signer: "payer",
                transaction_base64: "unsigned",
              },
            },
          },
        ],
      },
    );
    poll.mockResolvedValueOnce(update);
    await expect(session.sync()).rejects.toThrow("not monotonically ordered");
    expect(snapshot()).toBe(before);
    expect(session.actions.pending()).toEqual([]);
    expect(commit).not.toHaveBeenCalled();
    await read(question, prompt(3), state(4, "complete"));
    expect(poll).toHaveBeenLastCalledWith(sessionId, {
      cursor: startPage.cursor,
    });
    expect(snapshot().events).toEqual([
      state(1),
      question,
      prompt(3),
      state(4, "complete"),
    ]);
    expect(snapshot().activeWallet).toBeUndefined();
  });

  it("adopts neither a malformed start's turn nor a malformed Stop's outcome", async () => {
    const bad = setup();
    bad.start.mockResolvedValueOnce(
      page([state(3), prompt(2)], { started_turn_id: turnId }),
    );
    await expect(bad.session.sendAsync("New question")).rejects.toThrow(
      "not monotonically ordered",
    );
    expect(bad.snapshot().turnId).toBeUndefined();
    expect(bad.snapshot().isStartUncertain).toBe(true);
    const { session, interrupt, read, snapshot } = setup();
    await read(legacy(10), state(1));
    const before = snapshot();
    const stopped = page(
      [legacy(10), legacy(11), state(1), state(2, "interrupted")],
      { stopped_turn_id: turnId },
    );
    interrupt
      .mockResolvedValueOnce(page([state(3, "interrupted"), prompt(2)]))
      .mockResolvedValueOnce(stopped);
    await expect(session.interrupt()).rejects.toThrow(
      "not monotonically ordered",
    );
    expect(snapshot().events).toBe(before.events);
    expect(snapshot().stoppedTurnId).toBeUndefined();
    await session.interrupt();
    expect(snapshot().turnState).toBe("interrupted");
    expectOrdered(snapshot().events, stopped.events);
    expect(snapshot().events[2]).toBe(before.events[1]);
  });

  it("reconnects after a malformed SSE page at the last accepted cursor", async () => {
    const { session, read, stream, snapshot } = setup();
    await read(state(1));
    stream.mockImplementationOnce(async (_id, _opts, frame) => {
      frame("page", page([prompt(2), { ...state(1), event_id: "other" }]));
    });
    session.startStreaming();
    await vi.advanceTimersByTimeAsync(0);
    expect(snapshot().events).toEqual([state(1)]);
    expect(snapshot().error).toBeInstanceOf(TypeError);
    await vi.advanceTimersByTimeAsync(500);
    expect(stream.mock.calls[1]![1].cursor).toBe("cursor-1");
    stream.mock.calls[1]![2]("page", page([prompt(2)]));
    expect(snapshot().events).toEqual([state(1), prompt(2)]);
    expect(snapshot().error).toBeUndefined();
  });

  it("drops a rejected cursor on a failed resync and backfills late legacy rows on retry", async () => {
    const { session, read, poll, snapshot } = setup();
    const first = await read(legacy(118), state(1));
    const before = snapshot();
    const full = page([legacy(118), legacy(119), state(1), prompt(2)]);
    const expired = new AgentApiError(400, "cursor_expired", "expired", false);
    poll
      .mockRejectedValueOnce(expired)
      .mockResolvedValueOnce(page([...first.events, prompt(2), legacy(119)]))
      .mockResolvedValueOnce(full);
    await expect(session.sync()).rejects.toThrow("not monotonically ordered");
    expect(snapshot()).toBe(before);
    expect(await session.sync()).toBe(full);
    expect(poll).toHaveBeenNthCalledWith(4, sessionId, { cursor: undefined });
    expectOrdered(snapshot().events, full.events);
    const fresh = setup();
    await fresh.read(...full.events);
    expect(snapshot().events).toEqual(fresh.snapshot().events);
  });

  it("omits a rejected cursor from a send after an unsuccessful full read", async () => {
    const { session, read, poll, start } = setup();
    await read(legacy(4));
    poll
      .mockRejectedValueOnce(
        new AgentApiError(400, "invalid_cursor", "bad", false),
      )
      .mockRejectedValueOnce(new Error("offline"));
    await expect(session.sync()).rejects.toThrow("offline");
    start.mockResolvedValueOnce(
      page([state(1), prompt(2)], { started_turn_id: turnId }),
    );
    await session.sendAsync("New question");
    expect(start.mock.calls[0]![0]).not.toHaveProperty("cursor");
  });

  it("replays the full page for a staged completion recovered without a cursor", async () => {
    const { session, read, poll } = setup();
    await read(legacy(4));
    const full = page([
      legacy(4),
      state(1),
      {
        ...meta(2),
        type: "tool_complete",
        id: "stage",
        tool_name: "evm_stage_tx",
        result: {},
      },
      state(3, "complete"),
    ]);
    poll
      .mockRejectedValueOnce(
        new AgentApiError(400, "cursor_expired", "expired", false),
      )
      .mockResolvedValueOnce(full)
      .mockResolvedValueOnce({ ...full, builds: [] });
    await session.sync();
    expect((await session.completedBuilds()).builds).toEqual([]);
    expect(poll).toHaveBeenLastCalledWith(
      sessionId,
      expect.objectContaining({ cursor: undefined }),
    );
  });

  it("orders the legacy page boundary across a Stop rewind", async () => {
    const { session, poll, interrupt, snapshot } = setup();
    const prefix = Array.from({ length: 1000 }, (_, i) => legacy(i + 1));
    const tail = [legacy(1001), state(1), prompt(2)];
    const first = page(prefix, { has_more: true, cursor: "legacy" });
    const second = page(tail, { cursor: "live" });
    poll.mockResolvedValueOnce(first).mockResolvedValueOnce(second);
    await session.sync();
    await session.sync();
    expectOrdered(snapshot().events, [...prefix, ...tail]);
    interrupt.mockResolvedValueOnce({ ...first, stopped_turn_id: turnId });
    poll.mockResolvedValueOnce(
      page([...tail, state(3, "interrupted")], { cursor: "done" }),
    );
    await session.interrupt();
    await session.sync();
    expect(poll.mock.calls.map(([, options]) => options?.cursor)).toEqual([
      undefined,
      "legacy",
      "legacy",
    ]);
    expectOrdered(snapshot().events, [
      ...prefix,
      ...tail,
      state(3, "interrupted"),
    ]);
    poll.mockResolvedValueOnce(page([]));
    await session.sync();
    expect(poll).toHaveBeenLastCalledWith(sessionId, { cursor: "done" });
  });

  it("retains distinct negative legacy positions and deduplicates a transient prompt by key", async () => {
    const { read, snapshot } = setup();
    const echo = {
      ...legacy(Number.MAX_SAFE_INTEGER),
      message_key: prompt(2).message_key,
    };
    const first = await read(legacy(1), echo, state(1));
    await read(
      ...first.events,
      prompt(2),
      state(Number.MAX_SAFE_INTEGER, "complete"),
    );
    expect(first.events.map((e) => e.sequence)).toEqual([
      1,
      Number.MAX_SAFE_INTEGER,
      1,
    ]);
    expect(snapshot().events.map((e) => e.sequence)).toEqual([
      Number.MIN_SAFE_INTEGER,
      -1,
      1,
      2,
      Number.MAX_SAFE_INTEGER,
    ]);
    expect(snapshot().messages.at(-1)).toEqual(prompt(2));
    expect(snapshot().messages).toHaveLength(2);
  });

  it.each([{ history: [] }, { history: [legacy(118)] }])(
    "clears a send on the first new prompt, never on a legacy backfill (%#)",
    async ({ history }) => {
      const { session, read, start, stream, snapshot } = setup();
      if (history.length) await read(...history);
      start.mockResolvedValueOnce(
        page([legacy(119)], { started_turn_id: turnId }),
      );
      await session.sendAsync("New question");
      if (history.length)
        expect(start.mock.calls[0]![0].cursor).toBe("cursor-118");
      await vi.advanceTimersByTimeAsync(0);
      const frame = stream.mock.calls[0]![2];
      frame("message", {
        turn_id: turnId,
        revision: 1,
        message: {
          sender: "agent",
          message_key: "fresh:response",
          content: "Checking",
          is_streaming: false,
        },
      });
      frame("page", page([legacy(120), state(1)]));
      expect(snapshot().liveMessages?.[0]?.sequence).toBe(0);
      expect(snapshot().pendingUserMessage).toBe("New question");
      frame("page", page([prompt(2)]));
      expect(snapshot().pendingUserMessage).toBeUndefined();
    },
  );

  it("recovers an uncertain send after a legacy-only cursor", async () => {
    const { session, read, poll, start, interrupt, snapshot } = setup();
    await read(legacy(118));
    const accepted = page([state(1), prompt(2)], { started_turn_id: turnId });
    poll.mockResolvedValueOnce(accepted);
    start
      .mockRejectedValueOnce(new Error("lost"))
      .mockResolvedValueOnce(accepted);
    interrupt.mockResolvedValueOnce(
      page([state(3, "interrupted")], { stopped_turn_id: turnId }),
    );
    await expect(session.sendAsync("New question")).rejects.toThrow("lost");
    await session.interrupt();
    expect(start.mock.calls[1]![1]!.idempotencyKey).toBe(
      start.mock.calls[0]![1]!.idempotencyKey,
    );
    expect(interrupt).toHaveBeenCalledWith(sessionId, turnId);
    expect(snapshot().pendingUserMessage).toBeUndefined();
    expect(snapshot().isStartUncertain).toBe(false);
  });

  it.each([
    [legacy(8), legacy(7)],
    [state(0)],
    [legacy(0)],
    [legacy(8), state(-1)],
    [state(1), question, { ...question, revision: 2, sequence: 1 }],
    [state(1), legacy(118)],
    [legacy(118), state(2), prompt(1)],
    [legacy(118), state(1), { ...state(1), event_id: "new-id" }],
    [legacy(Number.MAX_SAFE_INTEGER + 1)],
    [state(8), { ...prompt(1), event_id: "evt_legacy_1" }],
  ])(
    "rejects invalid order with no retained prefix (%#)",
    async (...events) => {
      const { read, snapshot } = setup();
      await expect(read(...events)).rejects.toThrow(
        "not monotonically ordered",
      );
      await read(state(1));
      expect(snapshot().events).toEqual([state(1)]);
    },
  );
});

describe("Action acknowledgments", () => {
  it("borrows only the pending position until its durable event arrives", async () => {
    const { session, read, fetch, submit, snapshot } = setup();
    await read(state(1), question, state(3));
    const onResolved = vi.fn();
    session.actions.on("resolved", onResolved);
    fetch.mockResolvedValueOnce(Response.json({ action: answer }));
    const receipt = await submit();
    expect(receipt).toEqual(resolved(2));
    expect(snapshot().events[1]).toBe(receipt);
    expect(session.actions.pending()).toEqual([]);
    expect(snapshot().cursor).toBe("cursor-3");
    await read(prompt(4), resolved(5));
    const durable = snapshot().events.at(-1);
    expect(durable).toEqual(resolved(5));
    expect(session.actions.get(answer.id)).toBe(durable);
    expect(receipt).toEqual(resolved(2));
    await read(question, resolved(5), state(6, "complete"));
    expect(snapshot().events.filter((e) => e.type === "action")).toEqual([
      durable,
    ]);
    expect(onResolved).toHaveBeenCalledOnce();
  });

  it.each([false, true])(
    "inserts missing stream events before a positioned reply (cold %s)",
    async (cold) => {
      const { session, read, respond, submit, snapshot } = setup();
      if (cold) session.actions.ingest(question);
      else await read(legacy(118), state(1), question);
      const reply = resolved(5);
      respond.mockResolvedValueOnce(reply);
      expect(await submit()).toBe(reply);
      const full = [
        legacy(118),
        state(1),
        question,
        prompt(3),
        state(4),
        reply,
      ];
      await read(...full);
      expectOrdered(
        snapshot().events,
        full.filter((e) => e !== question),
      );
      const fresh = setup();
      await fresh.read(...full);
      expect(fresh.snapshot().events).toEqual(snapshot().events);
    },
  );

  it.each([1, 2])(
    "keeps a durable revision %i that won the response race",
    async (revision) => {
      const { read, submit, fetch, snapshot, session } = setup();
      await read(state(1), question);
      let finish!: (value: Response) => void;
      fetch.mockReturnValueOnce(
        new Promise((resolve) => {
          finish = resolve;
        }),
      );
      const pending = submit();
      const durable = resolved(4, revision);
      await read(prompt(3), durable);
      finish(Response.json({ action: answer }));
      expect(await pending).toBe(durable);
      expect(session.actions.get(answer.id)).toBe(durable);
      expect(snapshot().events).toEqual([state(1), prompt(3), durable]);
    },
  );

  it.each([
    { id: "wrong" },
    { turn_id: "wrong" },
    { revision: 0 },
    { revision: 1.5 },
    { state: "pending" },
    { event_id: "partial" },
    { sequence: 4, occurred_at: 4 },
    { ...meta(0) },
    { ...meta(4), occurred_at: null },
  ])(
    "rejects invalid replies and retries with the original key (%#)",
    async (patch) => {
      const { read, submit, fetch, respond, snapshot, session } = setup();
      await read(state(1), question);
      fetch
        .mockResolvedValueOnce(
          Response.json({ action: { ...answer, ...patch } }),
        )
        .mockResolvedValueOnce(Response.json({ action: answer }));
      await expect(submit()).rejects.toThrow("Invalid action acknowledgment");
      expect(session.actions.pending()).toEqual([question]);
      expect(snapshot().events).toEqual([state(1), question]);
      await session.actions.retry(question.id);
      expect(respond.mock.calls[1]![4]).toBe(respond.mock.calls[0]![4]);
      expect(session.actions.get(question.id)).toEqual(resolved(2));
    },
  );

  it("accepts revisions in place or in gaps and rejects collisions and ordinary regressions", async () => {
    const { session, read, respond, submit, snapshot } = setup();
    const collision = { ...resolved(5), event_id: "other" };
    await read(state(1), question, state(5));
    const before = snapshot();
    await expect(read(resolved(3), prompt(4))).rejects.toThrow(
      "not monotonically ordered",
    );
    await expect(read(collision)).rejects.toThrow("not monotonically ordered");
    expect(snapshot()).toBe(before);
    respond.mockResolvedValueOnce(collision);
    await expect(submit()).rejects.toThrow("not monotonically ordered");
    expect(session.actions.pending()).toEqual([question]);
    await read(question, resolved(2), resolved(2, 2), resolved(3, 3), question);
    expect(snapshot().events).toEqual([state(1), resolved(3, 3), state(5)]);
  });
});
