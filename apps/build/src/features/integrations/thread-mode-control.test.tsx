import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ThreadModeControl } from "./thread-mode-control";

describe("ThreadModeControl", () => {
  it("explains the modes behind the shared (?)", () => {
    const onChange = vi.fn();
    render(<ThreadModeControl value="single" onChange={onChange} />);

    fireEvent.click(screen.getByRole("button", { name: "About thread mode" }));
    expect(screen.getByRole("tooltip")).toHaveTextContent(
      "In either mode, /new starts a fresh conversation.",
    );

    fireEvent.click(screen.getByRole("radio", { name: "Multiple threads" }));
    expect(onChange).toHaveBeenCalledWith("multi");
  });
});
