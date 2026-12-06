import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { BuildPreview } from "./build-review-api";
import { ManagedSenderNotice } from "./managed-sender";

const build = {
  id: "bld_0123456789abcdef0123456789abcdef",
  digest: "ab".repeat(32),
} as BuildPreview;
const signer = { address: "So1", custody: "aomi" } as const;

describe("an Aomi-managed sender", () => {
  it("hands only an rcap_ link the commit request that claims the Build", async () => {
    const writeText = vi.fn(async () => undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    const { unmount } = render(
      <ManagedSenderNotice
        signer={signer}
        build={build}
        review="rcap_abcdefgh"
      />,
    );
    const request = screen.getByTestId("managed-commit-request").textContent!;
    expect(JSON.parse(request.slice(request.indexOf("{")))).toEqual({
      build: build.id,
      digest: build.digest,
      review: "rcap_abcdefgh",
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Copy commit request" }),
    );
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(request));
    unmount();

    render(
      <ManagedSenderNotice
        signer={signer}
        build={build}
        review="cap_abcdefgh"
      />,
    );
    expect(screen.queryByTestId("managed-commit-request")).toBeNull();
  });
});
