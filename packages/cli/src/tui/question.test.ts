// @vitest-environment node
import { it, expect, vi } from "vitest";
import type { Turn, UserInputAction, UserInputField } from "@aomi-labs/client";
import { Question } from "./question";
function form(fields: UserInputField[]) {
  const action = {
    id: "id",
    revision: 1,
    request: { type: "user_input", kind: "form", title: "Choose", fields },
  } as UserInputAction;
  const actions = {
    pending: () => [action],
    submitResult: vi.fn(),
    reject: vi.fn(),
  };
  const turn = { session: { actions } } as unknown as Turn;
  return { question: new Question(action, turn, vi.fn()), actions, action };
}
it("validates amount precision and submits typed answers once", () => {
  const { question, actions } = form([
    {
      name: "size",
      label: "Deposit",
      field_type: "amount",
      required: true,
      quantity: { token: "USDC", decimals: 2, max: "10" },
    },
    { name: "enabled", label: "Continue", field_type: "boolean" },
  ]);
  question.answer("1.234");
  expect(question.render().join(" ")).toContain("Up to 2 decimals");
  question.answer("2.50");
  question.key("\x1b[B");
  question.answer("");
  question.answer("");
  expect(actions.submitResult).toHaveBeenCalledExactlyOnceWith("id", {
    status: "user_input",
    value: { size: "2.50", enabled: false },
  });
});
it("handles selections and refuses stale actions even on skip", () => {
  const { question, action, actions } = form([
    {
      name: "options",
      field_type: "multi_select",
      label: "Pick",
      options: [
        { label: "One", id: "one" },
        { label: "Two", id: "two" },
      ],
    },
  ]);
  question.key(" ");
  actions.pending = () => [{ ...action, revision: 2 }];
  question.answer("");
  question.key("\x13");
  expect(actions.submitResult).not.toHaveBeenCalled();
  expect(actions.reject).not.toHaveBeenCalled();
});
