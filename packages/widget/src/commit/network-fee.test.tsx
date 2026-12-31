import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { NetworkFeeValue } from "./network-fee";

const data = vi.hoisted(() => ({ history: vi.fn() }));
vi.mock("@/portfolio/portfolio-context", () => ({
  useOptionalPortfolio: () => data,
}));

const chain = "eip155:8453";

it("prices the actual fee near confirmation and reveals every native digit on tap", async () => {
  const at = Math.floor(Date.now() / 1000) - 3600;
  const fee = "0.0000019158555 ETH";
  data.history.mockResolvedValueOnce({
    asset: chain + "/native",
    span: "7d",
    points: [
      [at - 300, 1371.1],
      [at + 3600, 4000],
    ],
  });
  render(<NetworkFeeValue chain={chain} fee={fee} at={at} />);
  const button = await screen.findByText("≈ $0.0026");
  expect(button.getAttribute("title")).toBe(fee);
  fireEvent.click(button);
  expect(screen.getByText(fee)).toBeTruthy();
});

it("looks up Solana mainnet fees using the portfolio deployment and the receipt age", async () => {
  const at = Math.floor(Date.now() / 1000) - 14 * 86400;
  data.history.mockResolvedValueOnce({
    asset: "solana:mainnet-beta/native",
    span: "30d",
    points: [[at, 125]],
  });
  render(<NetworkFeeValue chain="solana:mainnet" fee="0.001 SOL" at={at} />);
  expect(await screen.findByText("≈ $0.13")).toBeTruthy();
  expect(data.history).toHaveBeenLastCalledWith(
    "solana:mainnet-beta/native",
    "30d",
  );
});

it("keeps the native amount on testnets, mismatches and unavailable or stale prices", async () => {
  const at = Math.floor(Date.now() / 1000);
  data.history.mockClear();
  const view = render(
    <NetworkFeeValue chain="eip155:84532" fee="0.001 ETH" at={at} />,
  );
  view.rerender(<NetworkFeeValue chain={chain} fee="0.001 USDC" at={at} />);
  view.rerender(<NetworkFeeValue chain={chain} fee="0.001 ETH" />);
  expect(data.history).not.toHaveBeenCalled();
  data.history.mockResolvedValueOnce({
    asset: chain + "/native",
    span: "7d",
    points: [[at - 86400, 5000]],
  });
  view.rerender(<NetworkFeeValue chain={chain} fee="0.001 ETH" at={at} />);
  await act(async () => {
    await data.history.mock.results[0].value;
  });
  expect(screen.getByText("0.001 ETH")).toBeTruthy();
  data.history.mockRejectedValueOnce(new Error("No price"));
  view.rerender(
    <NetworkFeeValue chain="eip155:56" fee="0.00001234567 BNB" at={at} />,
  );
  expect(await screen.findByText("0.00001235 BNB")).toBeTruthy();
});
