import { expect, it } from "vitest";
import { CONTINUE_REQUEST, ideaMessage } from "@/frame/onboarding";
import { guestQuestion } from "./guest-question";
import { HELP_REQUEST } from "./guided-question";

const user = (text: string) => ({
  role: "user",
  content: [{ type: "text", text }],
});

it("finds the last question a guest asked in their own words", () => {
  const story = ideaMessage({
    label: "BTC turns",
    prompt: "Is BTC done?",
    url: "https://news.example/btc",
    context: "BTC −3%",
    source: "CoinGecko",
  });
  expect(
    guestQuestion([
      user("Older?"),
      user(`${story}\n\n${HELP_REQUEST}`),
      { role: "assistant", content: "Sure." },
      user(CONTINUE_REQUEST),
      user("Continue"),
    ]),
  ).toBe("Is BTC done?");
  // One line, so a paste never sends half of it.
  expect(guestQuestion([user("  First line\nsecond\n\nthird ")])).toBe(
    "First line second third",
  );
  expect(guestQuestion([user(CONTINUE_REQUEST)])).toBeUndefined();
  expect(guestQuestion([])).toBeUndefined();
});
