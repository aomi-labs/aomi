import { describe, expect, it } from "vitest";
import { shownAmount } from "./amount";

describe("shownAmount", () => {
  it.each([
    ["0.008628513992210969", "0.008628"],
    ["0.0000009", "<0.000001"],
    ["0.000000", "0"],
    ["12.5", "12.5"],
    ["79700.1234567", "79700.123456"],
    ["100", "100"],
    ["-0.0064362", "-0.006436"],
    ["1e-7", "1e-7"],
  ])("%s reads %s", (whole, shown) => {
    expect(shownAmount(whole)).toBe(shown);
  });
});
