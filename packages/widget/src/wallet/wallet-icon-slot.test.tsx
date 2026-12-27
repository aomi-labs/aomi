import { cleanup, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, expect, it, vi } from "vitest";
import { WalletMark } from "./wallet-brands";
import { WalletIconSlot } from "./wallet-icon-slot";

const sdkLoads = vi.hoisted(() => ({ privy: vi.fn() }));
vi.mock("@/wallet/providers/privy/privy-adapter", () => {
  sdkLoads.privy();
  return { privyAdapter: { id: "privy" } };
});

afterEach(cleanup);

it("shows the Privy mark before SDK boot and after an external wallet connects", () => {
  const label = "Privy";
  const view = render(<WalletIconSlot id={label} label={label} />);
  const mark = screen.getByTitle(label);
  expect(mark).toHaveAttribute("data-wallet-brand", "privy");
  view.rerender(
    <>
      <WalletIconSlot id={label} label={label} />
      <WalletIconSlot id="rabby-wallet" label="Rabby" provider="siwe" />
    </>,
  );
  expect(screen.getByTitle(label)).toHaveAttribute(
    "data-wallet-brand",
    "privy",
  );
  expect(screen.getByTitle("Rabby")).toHaveAttribute(
    "data-wallet-brand",
    "rabby",
  );
  expect(sdkLoads.privy).not.toHaveBeenCalled();
});

it("keeps the Privy glyph sized and painted in compact account rows", () => {
  const { container } = render(<WalletMark name="Privy" size={17} />);
  const svg = container.querySelector("svg");
  expect(svg).toHaveClass("shrink-0");
  expect(svg).toHaveAttribute("width", "17");
  expect(svg?.querySelector("path")).toHaveAttribute("fill", "currentColor");
  expect(svg?.querySelector("path")?.getAttribute("d")).toBeTruthy();
});
