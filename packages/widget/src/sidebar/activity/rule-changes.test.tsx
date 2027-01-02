import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { RuleHistoryRow, useRuleChanges } from "./rule-changes";

const getChange = vi.hoisted(() => vi.fn());
const navigate = vi.hoisted(() => vi.fn());
vi.mock("@/frame/navigation", () => ({
  useFrameNavigation: () => ({ navigate }),
}));
vi.mock("@/account/transport", () => {
  const aomi = { account: { rules: { getChange } } };
  return { useShellAomi: () => aomi };
});

function Waiting() {
  const { changes, settled } = useRuleChanges(["c-1"]);
  return (
    <>
      <p>{changes.map(({ id }) => id).join() || "none"}</p>
      {settled.map((change) => (
        <RuleHistoryRow key={change.id} {...change} />
      ))}
    </>
  );
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it("moves a change that the owner answered somewhere else to History", async () => {
  vi.useFakeTimers();
  const later = () => act(() => vi.advanceTimersByTimeAsync(10_000));
  const wallet = { id: "g-1", name: "Trading" };
  getChange.mockResolvedValue({ id: "c-1", state: "waiting", wallet });
  render(<Waiting />);
  await act(() => vi.advanceTimersByTimeAsync(0));
  expect(screen.getByText("c-1")).toBeInTheDocument();
  // A read that fails says nothing about it.
  getChange.mockRejectedValueOnce(new Error("offline"));
  await later();
  expect(screen.getByText("c-1")).toBeInTheDocument();
  getChange.mockResolvedValue({ id: "c-1", state: "applied", wallet });
  await later();
  expect(screen.getByText("none")).toBeInTheDocument();
  // It is over: a History line that opens the wallet's rules.
  const row = screen.getByTestId("activity-rules-row");
  expect(row).toHaveTextContent("Rules of TradingSaved");
  row.click();
  expect(navigate).toHaveBeenCalledWith({ name: "rules", wallet: "g-1" });
  const reads = getChange.mock.calls.length;
  await later();
  expect(getChange).toHaveBeenCalledTimes(reads);
});
