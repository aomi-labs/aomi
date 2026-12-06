import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { managedSender, type BuildPreview } from "./build-review-api";

import { commitRequest, ManagedSenderNotice } from "./managed-sender";

const build = (signer: BuildPreview["signer"]): BuildPreview =>
  ({
    id: "bld_0123456789abcdef0123456789abcdef",
    chain: "solana",
    digest: "ab".repeat(32),
    state: "ready",
    expires_at: 0,
    txs: [],
    effects: null,
    fees: null,
    price: {
      asset: "USDC",
      amount_atomic: "134009",
      unit: "cu",
      quantity: "1",
      rate: "1",
    },
    policy: { passes: true },
    sender: "SoLDottie1111111111111111111111111111111111",
    signer,
    review_url: "",
  }) as BuildPreview;

describe("an Aomi-managed sender", () => {
  it("is recognised only when Aomi holds the key", () => {
    expect(
      managedSender(build({ address: "So1", custody: "aomi" })),
    ).not.toBeNull();
    expect(
      managedSender(build({ address: "So1", custody: "external" })),
    ).toBeNull();
    expect(managedSender(build(null))).toBeNull();
  });

  it("explains who approves it and never offers a browser wallet", () => {
    render(
      <ManagedSenderNotice
        signer={{
          address: "So1",
          custody: "aomi",
          yours: true,
          label: "Sol Dottie",
          approve_url: "https://staging.aomi.chat/settings/account",
        }}
      />,
    );
    expect(screen.getByText(/Sol Dottie \(So1\)/)).toBeInTheDocument();
    expect(screen.getByText(/cannot sign/)).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Sign in to Aomi to approve" }),
    ).toHaveAttribute("href", "https://staging.aomi.chat/settings/account");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("hands the holding account a commit request that claims the Build", async () => {
    const commit = {
      build: "bld_0123456789abcdef0123456789abcdef",
      digest: "ab".repeat(32),
      review: "rcap_abcdefgh",
    };
    const writeText = vi.fn(async () => undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    render(
      <ManagedSenderNotice
        signer={{ address: "So1", custody: "aomi", yours: false }}
        commit={commit}
      />,
    );
    const request = screen.getByTestId("managed-commit-request").textContent!;
    expect(request).toBe(commitRequest(commit));
    expect(JSON.parse(request.slice(request.indexOf("{")))).toEqual(commit);
    expect(screen.getByText(/Any\s+other account is refused/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Copy commit request" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(request));
    expect(await screen.findByRole("button", { name: "Copied" })).toBeInTheDocument();
  });

  it("offers no commit request without a Build review cap", () => {
    render(<ManagedSenderNotice signer={{ address: "So1", custody: "aomi" }} />);
    expect(screen.queryByTestId("managed-commit-request")).toBeNull();
  });
});
