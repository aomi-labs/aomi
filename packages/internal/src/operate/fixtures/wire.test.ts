import { describe, expect, it } from "vitest";
import { FIXTURES } from "./index";
import { exampleStatement, withExampleTrends } from "./wire";

const PROJECT = { id: 0, repositoryLink: "example/agents" };

describe("exampleStatement", () => {
  const statement = exampleStatement(PROJECT);

  it("reconciles the displayed totals with revenue, charges and daily entries", () => {
    const { grossRevenue, platformFees, serviceCharges, net } = statement.summary;
    expect(grossRevenue).toBeCloseTo(
      statement.revenue.reduce((sum, row) => sum + row.gross, 0), 2,
    );
    expect(platformFees).toBeCloseTo(
      statement.revenue.reduce((sum, row) => sum + row.platformFee, 0), 2,
    );
    expect(serviceCharges).toBeCloseTo(
      statement.charges.reduce((sum, row) => sum + row.amount, 0), 2,
    );
    expect(net).toBeCloseTo(
      statement.entries.reduce((sum, row) => sum + row.net, 0), 2,
    );
    expect(grossRevenue - platformFees - serviceCharges).toBeCloseTo(net, 2);
  });

  it("sorts entries newest day first and stamps every row with the source", () => {
    const days = statement.entries.map((entry) => entry.day);
    expect([...days].sort((a, b) => b.localeCompare(a))).toEqual(days);
    for (const row of [
      ...statement.revenue,
      ...statement.charges,
      ...statement.entries,
    ]) {
      expect(row.project).toBe(PROJECT);
      expect(row.agent).toBeTruthy();
    }
  });
});

describe("withExampleTrends", () => {
  it("fills trend metrics on cards without them; backend fields win", () => {
    const { agents, filled } = withExampleTrends([
      {
        agent: "real-agent",
        metrics: { errorRate: 0.5, p95LatencyMs: 1200, chats24h: null },
      },
    ]);
    expect(filled).toBe(true);
    expect(agents[0].metrics?.errorRate).toBe(0.5); // real value kept
    expect(agents[0].metrics?.p95LatencyMs).toBe(1200); // real value kept
    expect(agents[0].metrics?.chats24h).toBeGreaterThan(0); // example filled
    expect(agents[0].metrics?.chatsHourly).toHaveLength(24); // example filled
  });

  it("matches a known live agent to its own fixture instead of array order", () => {
    const { agents } = withExampleTrends([
      { agent: "playground-example", metrics: null },
      { agent: "goal-digger", metrics: null },
    ]);
    expect(agents.map((agent) => agent.agent)).toEqual([
      "playground-example",
      "goal-digger",
    ]);
    for (const agent of agents) {
      const fixture = FIXTURES.find((entry) => entry.meta.name === agent.agent);
      expect(fixture).toBeDefined();
      expect(agent.exampleFixture).toBe(agent.agent);
      expect(agent.metrics).toMatchObject(fixture!.card);
    }
  });

  it("leaves cards that already report live trend data untouched", () => {
    const agent = { agent: "live", metrics: { chats24h: 7 } };
    const { agents, filled } = withExampleTrends([agent]);
    expect(filled).toBe(false);
    expect(agents[0]).toBe(agent);
  });
});
