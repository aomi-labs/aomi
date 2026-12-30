import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { expect, it } from "vitest";
import { TimeField } from "./time-field";

function Form() {
  const [time, setTime] = useState("08:30");
  return (
    <>
      <TimeField aria-label="Local time" value={time} onChange={setTime} />
      <output>{time}</output>
    </>
  );
}

it.each([
  ["20:15", "20:15"],
  ["9", "09:00"],
  ["745", "07:45"],
  ["25:00", "08:30"],
  ["", "08:30"],
])("reads %j as %s once it is left", (typed, time) => {
  render(<Form />);
  const field = screen.getByLabelText("Local time");
  fireEvent.change(field, { target: { value: typed } });
  fireEvent.blur(field);
  expect(field).toHaveValue(time);
  expect(screen.getByRole("status")).toHaveTextContent(time);
});

it("turns the hour or the minutes with the arrow keys", () => {
  render(<Form />);
  const field = screen.getByLabelText<HTMLInputElement>("Local time");
  field.setSelectionRange(0, 0);
  fireEvent.keyDown(field, { key: "ArrowDown" });
  expect(field).toHaveValue("07:30");
  field.setSelectionRange(5, 5);
  fireEvent.keyDown(field, { key: "ArrowUp" });
  expect(field).toHaveValue("07:31");
});
