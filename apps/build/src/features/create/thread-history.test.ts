import { beforeEach, expect, it } from "vitest";
import { readHistory, saveHistory } from "./thread-history";
beforeEach(() => localStorage.clear());
it("restores the active conversation and previous conversations after reload", () => {
  let history = saveHistory("alice", { threads: [] }, "first");
  saveHistory("alice", history, "second");
  expect(readHistory("alice")).toEqual({
    active: "second",
    threads: ["second", "first"],
  });
});
it("keeps histories isolated by Aomi account", () => {
  saveHistory("alice", { threads: [] }, "private-thread");
  expect(readHistory("bob")).toEqual({ active: undefined, threads: [] });
});
it("starts a fresh conversation without losing history", () => {
  const history = saveHistory("alice", { threads: [] }, "first");
  saveHistory("alice", history);
  expect(readHistory("alice")).toEqual({
    active: undefined,
    threads: ["first"],
  });
});
