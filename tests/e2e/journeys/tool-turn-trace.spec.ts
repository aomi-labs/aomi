import { test, expect } from "../journey-fixture";
import { testIds } from "../../../packages/widget/src/test-ids";

test("a tool turn keeps its trace beside the final answer", async ({
  widget,
}) => {
  await widget.sendAndSettle("[tool] balance");
  await expect(widget.trace).toBeVisible();
  const step = widget.trace.getByTestId(testIds.traceStep).first();
  await expect(step).toBeVisible();
  // The row is the host's display, as given.
  await expect(
    step.getByText("Checked ETH balance", { exact: true }),
  ).toBeVisible();
  // The amount chip shows on the row and again in its opened detail.
  await expect(widget.trace.getByText("1.5 ETH").first()).toBeVisible();
});

test("a call the host is still working on reads as running", async ({
  widget,
}) => {
  // The fake host holds the turn after the call's progress update.
  await widget.submit("[slow] balance");
  await expect(widget.stop).toBeVisible();
  const step = widget.trace.getByTestId(testIds.traceStep).first();
  await expect(
    step.getByText("Checking ETH balance", { exact: true }),
  ).toBeVisible();
  await expect(step).toContainText("Running");
  await expect(widget.trace.getByText("Checked ETH balance")).toHaveCount(0);
  await expect(widget.trace.getByText("1.5 ETH")).toHaveCount(0);
  await widget.stop.click();
  await expect(widget.stop).toBeHidden();
});
