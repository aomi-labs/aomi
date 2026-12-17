import { test, expect } from "../journey-fixture";
import type { EventBody } from "../fake-backend/protocol";

const names = ["Rabby 1", "Rabby 2", "Main", "Rabby 3", "Privy"];
const tasks = ["Check balances", "Check fees", "Check routes"];
const calls = tasks.map((label, index) => ({
  agent_id: "agent-" + index,
  call_id: "task:" + (index + 1),
  label,
}));

test("wallet requests stay together and child runs stay with their turn", async ({
  widget,
  agent,
  page,
}) => {
  await widget.submit(
    "[wallets] Consolidate USDC from my five test wallets. Ask for each signature separately.",
  );
  await expect(
    widget.trace.getByText("Checking holdings", { exact: true }).first(),
  ).toBeVisible();
  const id = agent.sessions()[0]!.id;
  agent.appendTurnEvents(id, [
    {
      type: "tool_complete",
      id: "portfolio",
      call_id: "portfolio",
      tool_name: "portfolio_read",
      result: {},
      display: {
        icon: "glyph:wallet",
        title: {
          running: "Checking holdings",
          done: "Checked holdings",
          source: "host",
        },
        tier: 3,
        chips: [],
      },
    },
    ...calls.flatMap(({ agent_id, call_id, label }): EventBody[] => [
      {
        type: "task_started",
        agent_id,
        call_id,
        label,
        agent: "aomi/main",
        resumed: false,
      },
      {
        type: "task_completed",
        agent_id,
        call_id,
        status: "completed",
        message: label,
        staged_count: 0,
        steps: 1,
        duration_ms: 300,
      },
    ]),
    {
      type: "message",
      sender: "agent",
      content: "",
      message_key: "tasks",
      tool_call_id: "task",
      tool_name: "task",
      tool_arguments: { tasks: calls },
      tool_result: ["Task", JSON.stringify({ results: calls })],
    },
    ...names.map(
      (name, index): EventBody => ({
        type: "tool_complete",
        id: "request-" + index,
        call_id: "request-" + index,
        tool_name: "evm_commit_txs",
        result: { commits: [{ commit_id: "commit-" + index }] },
        display: {
          icon: "glyph:sign",
          tier: 0,
          title: {
            running: "Requesting signature",
            done: "Asked " + name + " USDC send",
            source: "host",
          },
          chips: [
            {
              kind: "chain",
              chain: index === 4 ? "eip155:5042" : "eip155:8453",
              icon: index === 4 ? "chain:eip155:5042" : "chain:eip155:8453",
              label: index === 4 ? "Arc" : "Base",
            },
            {
              kind: "status",
              status: index === 2 ? "awaiting_approval" : "awaiting_signature",
              label: index === 2 ? "Awaiting approval" : "Awaiting signature",
              icon: "glyph:pending",
            },
          ],
        },
      }),
    ),
    {
      type: "tool_complete",
      id: "read",
      call_id: "read",
      tool_name: "read_tool_output",
      result: {
        id: "t_first",
        source_call_id: "request-0",
        slice: "First wallet",
        eof: true,
      },
      display: {
        icon: "glyph:tool",
        tier: 4,
        title: {
          running: "Reading tool output",
          done: "Read tool output",
          source: "host",
        },
        chips: [],
      },
    },
  ]);
  const group = widget.trace.getByText("Wallet requests", { exact: true });
  await expect(group).toHaveCount(1);
  await expect(widget.trace).toContainText("5 steps");
  await expect(widget.trace.getByText("Read tool output")).toHaveCount(0);
  await group.click();
  for (const name of names)
    await expect(
      widget.trace.getByText("Asked " + name + " USDC send", { exact: true }),
    ).toBeVisible();
  await expect(
    widget.trace.getByText("Awaiting approval", { exact: true }),
  ).toBeVisible();
  await expect(
    widget.trace.getByText("Awaiting signature", { exact: true }),
  ).toHaveCount(4);
  await expect(widget.trace).toContainText(tasks[0]!);
  agent.finishWithCallbacks(
    id,
    names.map((_, index) => "commit-" + index),
    "Wallet request expired before signing.",
  );
  await expect(widget.replies.last()).toContainText(
    "5 wallet requests expired before signing.",
  );
  await expect(
    widget.replies
      .last()
      .getByText("Wallet request expired before signing.", { exact: true }),
  ).toHaveCount(0);
  await expect(widget.stop).toBeHidden();
  // Hold the second prompt before acknowledgement. The selector still has all
  // three completed children while the new assistant placeholder mounts.
  let resume!: () => void;
  const gate = new Promise<void>((resolve) => {
    resume = resolve;
  });
  await page.route(/\/v1\/agent\/chat(?:\/|$)/, async (route) => {
    if (route.request().method() === "POST") await gate;
    await route.fallback();
  });
  await widget.submit("[slow] Check just the first wallet again.");
  try {
    await expect(widget.replies.last()).toContainText("Working");
    await expect(widget.replies.last()).not.toContainText(tasks[0]!);
    await expect(widget.replies.last()).not.toContainText("Wallet requests");
  } finally {
    resume();
  }
  await expect(widget.replies.last()).toContainText("Checking ETH balance");
  for (const label of tasks)
    await expect(widget.replies.last()).not.toContainText(label);
  await widget.stop.click();
});
