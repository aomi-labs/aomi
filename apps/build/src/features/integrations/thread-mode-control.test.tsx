import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ThreadModeControl } from "./thread-mode-control";

describe("ThreadModeControl", () => {
  it("explains the modes behind the shared (?)", () => {
    const onChange = vi.fn();
    render(<ThreadModeControl value="single" onChange={onChange} />);

    fireEvent.click(
      screen.getByRole("button", { name: "About chats per person" }),
    );
    expect(screen.getByRole("tooltip")).toHaveTextContent(
      "Either way, /new starts a fresh one.",
    );

    fireEvent.click(screen.getByRole("radio", { name: "Several" }));
    expect(onChange).toHaveBeenCalledWith("multi");
  });
});
