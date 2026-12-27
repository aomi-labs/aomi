import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { expect, it } from "vitest";
import { PageBar, PageTools } from "./page-bar";

function Page() {
  const [query, onChange] = useState("");
  return (
    <>
      <PageBar>
        <PageTools
          search={{ label: "Search runs", query, onChange }}
          onClear={query ? () => onChange("") : undefined}
        />
      </PageBar>
      <input aria-label="Elsewhere" />
    </>
  );
}

const field = () => screen.queryByRole("textbox", { name: "Search runs" });

it("opens search with / and gives focus back on Escape", () => {
  render(<Page />);
  expect(field()).toBeNull();
  fireEvent.keyDown(document.body, { key: "/" });
  expect(field()).toHaveFocus();
  fireEvent.change(field()!, { target: { value: "sol" } });
  // The first Escape empties the field, the second closes it.
  fireEvent.keyDown(field()!, { key: "Escape" });
  expect(field()).toHaveValue("");
  fireEvent.keyDown(field()!, { key: "Escape" });
  expect(field()).toBeNull();
  expect(screen.getByRole("button", { name: "Search runs" })).toHaveFocus();
});

it("stays open while it holds text and closes when left empty", () => {
  render(<Page />);
  fireEvent.click(screen.getByRole("button", { name: "Search runs" }));
  fireEvent.change(field()!, { target: { value: "sol" } });
  fireEvent.blur(field()!);
  expect(field()).toHaveValue("sol");
  fireEvent.click(screen.getByRole("button", { name: "Clear" }));
  expect(field()).toBeNull();
});

it("leaves / alone while someone types elsewhere", () => {
  render(<Page />);
  fireEvent.keyDown(screen.getByLabelText("Elsewhere"), { key: "/" });
  expect(field()).toBeNull();
});
