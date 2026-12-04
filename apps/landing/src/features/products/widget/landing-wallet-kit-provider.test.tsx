import type { ReactNode } from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { LandingWalletKitProvider } from "./landing-wallet-kit-provider";

// The wallet kit exposes its own context to host children. Wagmi's provider
// sits inside a separate wallet runtime island.
vi.mock("@aomi-labs/widget/host-composition", () => ({
  AomiWalletKitProvider: ({ children }: { children: ReactNode }) => children,
}));

describe("LandingWalletKitProvider", () => {
  it("renders host children without a Wagmi provider", async () => {
    render(
      <LandingWalletKitProvider>
        <p>Review a transaction</p>
      </LandingWalletKitProvider>,
    );

    expect(await screen.findByText("Review a transaction")).toBeVisible();
  });
});
