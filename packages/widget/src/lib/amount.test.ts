import { describe, expect, it } from "vitest";
import { shownAmount } from "./amount";

describe("shownAmount", () => {
  it.each([
    ["3.000424", "3"],
    ["3.2149", "3.215"],
    ["0.000347123", "0.0003471"],
    ["0.008628513992210969", "0.008629"],
    ["0.0000034", "0.0000034"],
    ["0.0000000345", "0.00000003"],
    ["0.000000009", "<0.00000001"],
    ["0.000000", "0"],
    ["50000", "50,000"],
    ["79700.1234567", "79,700"],
    ["999999", "999,999"],
    ["999999.9", "1M"],
    ["1000000", "1M"],
    ["16857679.464198", "16.86M"],
    ["17099677.253858", "17.1M"],
    ["99999999.9", "100M"],
    ["123456789", "123.5M"],
    ["999960000", "1B"],
    ["1234567890.5", "1.235B"],
    ["2500000000000", "2.5T"],
    [
      "1461501637330902918203684832716283.019655",
      "1,461,501,637,330,902,918,204T",
    ],
    ["9.99996", "10"],
    ["-0.0064362", "-0.006436"],
    ["-0.000000001", "-<0.00000001"],
    ["1e-7", "1e-7"],
  ])("%s reads %s", (exact, shown) => {
    expect(shownAmount(exact)).toBe(shown);
  });
});

describe("shownAmount bounds", () => {
  it("rounds a cap up and a minimum down, never stricter than signed", () => {
    expect(shownAmount("1000.49", "up")).toBe("1,001");
    expect(shownAmount("1999.51", "down")).toBe("1,999");
    expect(shownAmount("123456789", "up")).toBe("123.5M");
    expect(shownAmount("123400001", "up")).toBe("123.5M");
    expect(shownAmount("0.000000009", "up")).toBe("0.00000001");
    expect(shownAmount("0.000000009", "down")).toBe("0");
    expect(shownAmount("1000.49")).toBe("1,000");
  });

  it("abbreviates a bound from 1M, still up for a cap and down for a minimum", () => {
    expect(shownAmount("16857679.464198", "up")).toBe("16.86M");
    expect(shownAmount("16857679.464198", "down")).toBe("16.85M");
    expect(shownAmount("1000000.01", "up")).toBe("1.001M");
    expect(shownAmount("1000000.01", "down")).toBe("1M");
    expect(shownAmount("999999.01", "up")).toBe("1M");
    expect(shownAmount("999999.99", "down")).toBe("999,999");
  });

  it("keeps the fraction when rounding an abbreviated bound", () => {
    expect(shownAmount("100000000.49", "up")).toBe("100.1M");
    expect(shownAmount("100000000.49", "down")).toBe("100M");
    expect(shownAmount("100000000.49")).toBe("100M");
  });
});
