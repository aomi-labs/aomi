import { test, expect } from "../journey-fixture";

test("a tool turn keeps its trace beside the final answer", async ({
  widget,
}) => {
  await widget.sendAndSettle("[tool] balance");
  await expect(widget.trace).toBeVisible();
  // A finished turn folds to one line; its steps are a click away.
  await widget.trace
    .getByRole("button", { name: /^(Worked for|Finished)/ })
    .click();
  // The row is the host's display, as given.
  await expect(
    widget.trace
      .getByTestId("trace-burst-title")
      .getByText("Checked ETH balance", { exact: true }),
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
  const title = widget.trace.getByTestId("trace-burst-title");
  await expect(title).toHaveText("Checking ETH balance");
  await expect(title).toHaveClass(/aui-working-shimmer/);
  await expect(widget.trace.getByText("Checked ETH balance")).toHaveCount(0);
  await expect(widget.trace.getByText("1.5 ETH")).toHaveCount(0);
  await widget.stop.click();
  await expect(widget.stop).toBeHidden();
});
