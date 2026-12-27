import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { Spark } from "./spark";

it("says a bar's value and time while it is pointed at", async () => {
  render(
    <Spark
      label="Chats by hour"
      values={[0, 4, null]}
      at={(index) => `${index}:00`}
      format={(value) => `${value} chats`}
    />,
  );
  const [bars] = screen.getByRole("img", { name: "Chats by hour" }).children;
  fireEvent.pointerEnter(bars.children[1]);
  expect((await screen.findAllByText("4 chats")).length).toBeGreaterThan(0);
  fireEvent.pointerEnter(bars.children[2]);
  expect((await screen.findAllByText("No reading")).length).toBeGreaterThan(0);
  fireEvent.pointerLeave(bars.parentElement!);
  expect(screen.queryByText("No reading")).toBeNull();
});
