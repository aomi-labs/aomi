import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useRuleChanges } from "./rule-changes";

const getChange = vi.hoisted(() => vi.fn());
vi.mock("@/account/transport", () => {
  const aomi = { account: { rules: { getChange } } };
  return { useShellAomi: () => aomi };
});

function Waiting() {
  const { changes } = useRuleChanges(["c-1"]);
  return <p>{changes.map(({ id }) => id).join() || "none"}</p>;
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it("lets go of a change that the owner answered somewhere else", async () => {
  vi.useFakeTimers();
  const later = () => act(() => vi.advanceTimersByTimeAsync(10_000));
  getChange.mockResolvedValue({ id: "c-1", state: "waiting" });
  render(<Waiting />);
  await act(() => vi.advanceTimersByTimeAsync(0));
  expect(screen.getByText("c-1")).toBeInTheDocument();
  // A read that fails says nothing about it.
  getChange.mockRejectedValueOnce(new Error("offline"));
  await later();
  expect(screen.getByText("c-1")).toBeInTheDocument();
  getChange.mockResolvedValue({ id: "c-1", state: "applied" });
  await later();
  expect(screen.getByText("none")).toBeInTheDocument();
  const reads = getChange.mock.calls.length;
  await later();
  expect(getChange).toHaveBeenCalledTimes(reads);
});
