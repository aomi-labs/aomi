import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { RetiredDeviceAuth } from "./retired-device-auth";

describe("the retired CLI login page", () => {
  it("says how to upgrade and links to the device flow", () => {
    render(<RetiredDeviceAuth />);
    expect(screen.getByRole("heading")).toHaveTextContent(/retired/);
    expect(screen.getByText(/@aomi-labs\/cli@next/)).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /device sign-in page/ }),
    ).toHaveAttribute("href", "/oauth/device");
  });
});
