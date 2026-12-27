import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import { Segmented, type SegmentedOption } from "./segmented";

type Theme = "dark" | "light" | "auto";

const OPTIONS: SegmentedOption<Theme>[] = [
  { value: "dark", label: "Dark" },
  { value: "light", label: "Light" },
  { value: "auto", label: "System" },
];

function Harness({
  options = OPTIONS,
  onChange,
}: {
  options?: SegmentedOption<Theme>[];
  onChange?: (value: Theme) => void;
}) {
  const [value, setValue] = useState<Theme>("dark");
  return (
    <Segmented
      label="Theme"
      value={value}
      options={options}
      onChange={(next) => {
        setValue(next);
        onChange?.(next);
      }}
    />
  );
}

describe("Segmented", () => {
  it("is a radio group with a single tab stop on the selected option", () => {
    render(<Harness />);

    expect(screen.getByRole("radiogroup", { name: "Theme" })).toBeTruthy();
    const dark = screen.getByRole("radio", { name: "Dark" });
    expect(dark).toHaveAttribute("aria-checked", "true");
    expect(dark).toHaveAttribute("tabindex", "0");
    expect(screen.getByRole("radio", { name: "Light" })).toHaveAttribute(
      "tabindex",
      "-1",
    );
  });

  it("selects on click", () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);

    fireEvent.click(screen.getByRole("radio", { name: "System" }));
    expect(onChange).toHaveBeenCalledWith("auto");
    expect(screen.getByRole("radio", { name: "System" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
  });

  it("moves selection and focus with arrows, wrapping, Home and End", () => {
    render(<Harness />);
    const dark = screen.getByRole("radio", { name: "Dark" });
    const light = screen.getByRole("radio", { name: "Light" });
    const system = screen.getByRole("radio", { name: "System" });

    fireEvent.keyDown(dark, { key: "ArrowRight" });
    expect(light).toHaveAttribute("aria-checked", "true");
    expect(document.activeElement).toBe(light);

    fireEvent.keyDown(light, { key: "End" });
    expect(system).toHaveAttribute("aria-checked", "true");

    fireEvent.keyDown(system, { key: "ArrowDown" });
    expect(dark).toHaveAttribute("aria-checked", "true");
    expect(document.activeElement).toBe(dark);

    fireEvent.keyDown(dark, { key: "ArrowLeft" });
    expect(system).toHaveAttribute("aria-checked", "true");

    fireEvent.keyDown(system, { key: "Home" });
    expect(dark).toHaveAttribute("aria-checked", "true");
  });

  it("skips disabled options", () => {
    const onChange = vi.fn();
    render(
      <Harness
        onChange={onChange}
        options={[OPTIONS[0], { ...OPTIONS[1], disabled: true }, OPTIONS[2]]}
      />,
    );

    fireEvent.keyDown(screen.getByRole("radio", { name: "Dark" }), {
      key: "ArrowRight",
    });
    expect(onChange).toHaveBeenCalledWith("auto");
    expect(screen.getByRole("radio", { name: "Light" })).toBeDisabled();
  });

  it("moves the marker by transform, with its corners kept round", () => {
    const animate = vi.fn();
    Element.prototype.animate = animate;
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    let left = 0;
    const box = vi
      .spyOn(Element.prototype, "getBoundingClientRect")
      .mockImplementation(() =>
        left ? new DOMRect(left, 0, 80, 20) : new DOMRect(0, 0, 40, 20),
      );
    render(<Harness />);
    // The old marker is measured first, then the one that takes over.
    box.mockImplementationOnce(() => new DOMRect(0, 0, 40, 20));
    left = 100;
    fireEvent.click(screen.getByRole("radio", { name: "Light" }));
    const [frames, options] = animate.mock.calls[0]!;
    expect(frames[0].transform).toBe("translate(-100px, 0px) scale(0.5, 1)");
    expect(frames[1].transform).toBe("none");
    expect(Object.keys(frames[0])).toEqual(["transform", "borderRadius"]);
    expect(options.duration).toBe(140);
    box.mockRestore();
    vi.unstubAllGlobals();
    delete (Element.prototype as { animate?: unknown }).animate;
  });
});
