import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ago,
  formatCount,
  formatDate,
  formatDateTime,
  formatDuration,
  formatPercent,
  formatSmallUsd,
  shortAddress,
  shortDigest,
  tokenChainLabel,
} from "./format";

beforeEach(() => vi.useFakeTimers({ now: new Date("2026-12-24T12:00:00") }));
afterEach(() => vi.useRealTimers());

describe("values", () => {
  it("writes an EVM address in checksum casing, 6+4", () => {
    const address = "0xd8da6bf26964af9d7eed9e03e53415d37aa96045";
    expect(shortAddress(address)).toBe("0xd8dA…6045");
  });

  it("names a network from its id or cluster", () => {
    expect(tokenChainLabel("eip155:4663")).toBe("Robinhood Chain");
    expect(tokenChainLabel("solana:solana:devnet")).toBe("Solana Devnet");
    expect(tokenChainLabel("solana:mainnet-beta")).toBe("Solana");
  });

  it("adds the year only when it is not this one", () => {
    expect(formatDate("2026-12-01")).toBe("Dec 1");
    expect(formatDate("2025-12-01")).toBe("Dec 1, 2025");
    expect(formatDate("2025-12-01", new Date("2025-12-24T12:00:00Z"))).toBe(
      "Dec 1",
    );
    expect(formatDateTime(Date.now() / 1000)).toMatch(/^Dec 24, 12:00/);
    expect(formatDate(undefined)).toBe("–");
    expect(formatDate("soon")).toBe("–");
  });

  it("writes small, large and missing numbers", () => {
    expect(formatPercent(0.051)).toBe("5.1%");
    expect(formatPercent(0.0001)).toBe("<0.1%");
    expect(formatPercent(null)).toBe("–");
    expect(formatCount(12_345)).toBe("12,345");
    expect(formatCount(1_500_000)).toBe("1.5M");
    expect(formatSmallUsd(0.0064)).toBe("$0.0064");
    expect(formatSmallUsd(0.00001)).toBe("<$0.0001");
    expect(formatSmallUsd(5)).toBe("$5.00");
  });

  it("writes durations and time since", () => {
    expect(formatDuration(0.24)).toBe("240ms");
    expect(formatDuration(1.24)).toBe("1.2s");
    expect(formatDuration(65)).toBe("1m 5s");
    expect(ago(Date.now() / 1000 - 7200)).toBe("2 h ago");
  });

  it("cuts commits and digests to seven", () => {
    expect(shortDigest("sha256:7c21deadbeef9a")).toBe("7c21dea");
    expect(shortDigest(null)).toBe("–");
  });
});
