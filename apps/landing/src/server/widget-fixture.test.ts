// @vitest-environment node
import { describe, expect, it } from "vitest";
import { GET, POST } from "./widget-fixture";

describe("widget-fixture API", () => {
  it("serves public catalog models as an array and packages as an object", async () => {
    const modelsRes = await GET(
      new Request("http://localhost/api/widget-fixture/somm-aave/api/public/catalog/models"),
      { scenario: "somm-aave", path: ["api", "public", "catalog", "models"] },
    );
    expect(modelsRes.status).toBe(200);
    const models = await modelsRes.json();
    expect(Array.isArray(models)).toBe(true);
    expect(models).toEqual(["gpt-5"]);

    const packagesRes = await GET(
      new Request("http://localhost/api/widget-fixture/somm-aave/api/public/catalog/packages"),
      { scenario: "somm-aave", path: ["api", "public", "catalog", "packages"] },
    );
    expect(packagesRes.status).toBe(200);
    expect(await packagesRes.json()).toEqual({ packages: [] });
  });

  it("serves v1 agent sessions and chat event pages", async () => {
    const sessionsRes = await GET(
      new Request("http://localhost/api/widget-fixture/somm-aave/v1/agent/sessions?limit=100"),
      { scenario: "somm-aave", path: ["v1", "agent", "sessions"] },
    );
    expect(sessionsRes.status).toBe(200);
    const sessionsPage = await sessionsRes.json();
    expect(Array.isArray(sessionsPage.sessions)).toBe(true);
    expect(sessionsPage.sessions[0]).toMatchObject({
      id: "widget-fixture-somm-aave",
      title: "Idle USDC allocation",
      archived: false,
      origin: "widget",
    });

    const chatRes = await GET(
      new Request(
        "http://localhost/api/widget-fixture/somm-aave/v1/agent/chat/widget-fixture-somm-aave?wait=0",
      ),
      {
        scenario: "somm-aave",
        path: ["v1", "agent", "chat", "widget-fixture-somm-aave"],
      },
    );
    expect(chatRes.status).toBe(200);
    const page = await chatRes.json();
    expect(page.session_id).toBe("widget-fixture-somm-aave");
    expect(page.has_more).toBe(false);
    expect(page.events.length).toBeGreaterThanOrEqual(4);
    expect(page.events[0]).toMatchObject({
      type: "message",
      sender: "user",
      sequence: 1,
    });
    expect(page.events.at(-1)).toMatchObject({
      type: "turn_state_changed",
      state: "complete",
    });

    const repollRes = await GET(
      new Request(
        `http://localhost/api/widget-fixture/somm-aave/v1/agent/chat/widget-fixture-somm-aave?cursor=${page.cursor}`,
      ),
      {
        scenario: "somm-aave",
        path: ["v1", "agent", "chat", "widget-fixture-somm-aave"],
      },
    );
    const repollPage = await repollRes.json();
    expect(repollPage.events).toEqual([]);
    expect(repollPage.cursor).toBe(page.cursor);
  });

  it("handles POST v1/agent/chat with matching session_id", async () => {
    const res = await POST(
      new Request("http://localhost/api/widget-fixture/prediction-yes/v1/agent/chat", {
        method: "POST",
        headers: { "x-session-id": "widget-fixture-prediction-yes" },
      }),
      { scenario: "prediction-yes", path: ["v1", "agent", "chat"] },
    );
    expect(res.status).toBe(200);
    const page = await res.json();
    expect(page.session_id).toBe("widget-fixture-prediction-yes");
    expect(page.started_turn_id).toBe("widget-fixture-prediction-yes-turn-1");
  });

  it("serves SSE on chat stream and rejects trailing segments with 404", async () => {
    const streamRes = await GET(
      new Request(
        "http://localhost/api/widget-fixture/wallet-compound-borrow/v1/agent/chat/widget-fixture-wallet-compound-borrow/stream",
      ),
      {
        scenario: "wallet-compound-borrow",
        path: [
          "v1",
          "agent",
          "chat",
          "widget-fixture-wallet-compound-borrow",
          "stream",
        ],
      },
    );
    expect(streamRes.status).toBe(200);
    expect(streamRes.headers.get("content-type")).toContain("text/event-stream");

    const badSession = await GET(
      new Request("http://localhost/api/widget-fixture/somm-aave/v1/agent/sessions/s1/extra"),
      { scenario: "somm-aave", path: ["v1", "agent", "sessions", "s1", "extra"] },
    );
    expect(badSession.status).toBe(404);

    const badInterrupt = await POST(
      new Request("http://localhost/api/widget-fixture/somm-aave/v1/agent/chat/s1/interrupt/extra", {
        method: "POST",
      }),
      { scenario: "somm-aave", path: ["v1", "agent", "chat", "s1", "interrupt", "extra"] },
    );
    expect(badInterrupt.status).toBe(404);
  });
});
