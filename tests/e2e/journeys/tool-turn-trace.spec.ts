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
  await expect(step).toHaveText("Checked ETH balance");
  await expect(widget.trace.getByText("1.5 ETH")).toBeVisible();
});
