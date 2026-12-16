import { test, expect } from "../journey-fixture";
import { testIds } from "../../../packages/widget/src/test-ids";

test("a real 402 opens the payment setup gate and cannot admit or replay a turn", async ({
  widget,
  agent,
}) => {
  await widget.submit("[pay] premium");
  const gate = widget.page.getByTestId(testIds.paygate);
  await expect(gate).toBeVisible();
  await expect(gate.getByRole("status")).toContainText(
    "There aren’t enough credits for this request.",
  );
  // Checkout opens in place, not on another origin.
  await gate.getByRole("button", { name: "Add funds" }).click();
  const checkout = widget.page.getByRole("dialog", { name: "Add funds" });
  await expect(checkout).toBeVisible();
  await expect(gate.getByRole("status")).toBeHidden();
  await widget.page.keyboard.press("Escape");
  await expect(checkout).toBeHidden();
  await expect(gate).toBeVisible();
  expect(agent.starts()).toHaveLength(0);
  expect(agent.requestsSince(0, "chat.start")).toHaveLength(1);
  await expect(widget.stop).toBeHidden();
  await gate.getByRole("button", { name: "Dismiss", exact: true }).click();
  await expect(gate).toBeHidden();
  expect(agent.starts()).toHaveLength(0);
  expect(agent.requestsSince(0, "chat.start")).toHaveLength(1);
  await widget.sendAndSettle("after declining payment");
});
