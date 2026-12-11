import "@tanstack/react-start/server-only";
import {
  resolveWidgetFixture,
  type WidgetFixture,
} from "@/features/products/widget/fixture-data";

const TIMESTAMP_MS = Date.parse("2026-08-21T04:00:00.000Z");
const TIMESTAMP_SEC = Math.floor(TIMESTAMP_MS / 1000);

type FixtureParams = { scenario: string; path?: string[] };

function fixtureSession(sessionId: string, fixture: WidgetFixture) {
  return {
    id: sessionId,
    title: fixture.title,
    updatedAt: TIMESTAMP_MS,
    archived: false,
    origin: "widget" as const,
  };
}

function fixtureEventPage(
  sessionId: string,
  fixture: WidgetFixture,
  cursor?: string | null,
) {
  const turnId = `${sessionId}-turn-1`;
  const messages = [
    { sender: "user" as const, content: fixture.prompt },
    ...fixture.steps.map((step) => ({
      sender: "agent" as const,
      content: "",
      tool_name: step.name,
      tool_arguments: step.arguments,
      tool_result: [step.topic, JSON.stringify(step.result)] as [
        string,
        string,
      ],
    })),
    ...(fixture.answer
      ? [{ sender: "agent" as const, content: fixture.answer }]
      : []),
  ];
  const events = [
    ...messages.map((message, index) => {
      const sequence = index + 1;
      return {
        type: "message" as const,
        event_id: `${sessionId}-event-${sequence}`,
        sequence,
        turn_id: turnId,
        occurred_at: TIMESTAMP_SEC,
        message_key: `${sessionId}-msg-${sequence}`,
        ...message,
        ...("tool_name" in message
          ? { tool_call_id: `${sessionId}-tool-${sequence}` }
          : {}),
      };
    }),
    {
      type: "title" as const,
      event_id: `${sessionId}-event-${messages.length + 1}`,
      sequence: messages.length + 1,
      turn_id: turnId,
      occurred_at: TIMESTAMP_SEC,
      title: fixture.title,
    },
    {
      type: "turn_state_changed" as const,
      event_id: `${sessionId}-event-${messages.length + 2}`,
      sequence: messages.length + 2,
      turn_id: turnId,
      occurred_at: TIMESTAMP_SEC,
      state: "complete" as const,
    },
  ];
  const after = cursor ? Number.parseInt(cursor, 10) : 0;
  return {
    session_id: sessionId,
    cursor: String(events.length),
    events:
      Number.isFinite(after) && after > 0
        ? events.filter((event) => event.sequence > after)
        : events,
    has_more: false,
  };
}

function json(body: unknown, init?: ResponseInit) {
  return Response.json(body, {
    ...init,
    headers: { "Cache-Control": "no-store", ...init?.headers },
  });
}

export async function GET(request: Request, params: FixtureParams) {
  const [key, fixture] = resolveWidgetFixture(params.scenario);
  const segments = params.path ?? [];
  const path = segments.join("/");
  const defaultSessionId = `widget-fixture-${key}`;

  if (path === "api/public/catalog/models" || path === "api/thread/models")
    return json(["gpt-5"]);
  if (path === "api/public/catalog/packages") return json({ packages: [] });
  if (path === "api/thread/catalog") return json([]);
  if (path === "api/account")
    return json({ error: "fixture_anonymous" }, { status: 400 });
  if (path === "v1/agent/sessions")
    return json({
      sessions: [fixtureSession(defaultSessionId, fixture)],
      nextCursor: null,
    });
  if (segments[0] === "v1" && segments[1] === "agent" && segments[3]) {
    const sessionId = decodeURIComponent(segments[3]);
    if (segments[2] === "sessions" && segments.length === 4)
      return json(fixtureSession(sessionId, fixture));
    if (segments[2] === "chat" && segments.length === 4) {
      const cursor = new URL(request.url).searchParams.get("cursor");
      return json(fixtureEventPage(sessionId, fixture, cursor));
    }
    if (
      segments[2] === "chat" &&
      segments.length === 5 &&
      segments[4] === "stream"
    ) {
      return new Response("", {
        headers: {
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-store",
        },
      });
    }
  }

  return json({ error: "not_found" }, { status: 404 });
}

export async function POST(request: Request, params: FixtureParams) {
  const [key, fixture] = resolveWidgetFixture(params.scenario);
  const segments = params.path ?? [];
  const path = segments.join("/");
  const defaultSessionId = `widget-fixture-${key}`;

  if (path === "v1/agent/chat") {
    const sessionId =
      request.headers.get("x-session-id") ??
      request.headers.get("x-thread-id") ??
      defaultSessionId;
    return json({
      ...fixtureEventPage(sessionId, fixture),
      started_turn_id: `${sessionId}-turn-1`,
    });
  }
  if (
    segments[0] === "v1" &&
    segments[1] === "agent" &&
    segments[2] === "chat" &&
    segments[3] &&
    segments.length === 5 &&
    (segments[4] === "interrupt" || segments[4] === "steer")
  ) {
    return json(fixtureEventPage(decodeURIComponent(segments[3]), fixture));
  }
  if (path === "api/thread/model") {
    return json({
      success: true,
      rig: "gpt-5",
      baml: "fixture",
      created: false,
    });
  }

  return json({ error: "not_found" }, { status: 404 });
}
