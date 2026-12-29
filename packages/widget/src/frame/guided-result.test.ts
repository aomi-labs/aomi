import { expect, it } from "vitest";
import { guidedResult } from "./guided-result";

const source =
  "<!-- outcome:found -->\n## Compare lending rates\n- 100.003012 USDC\n- The rate can change.\n\nSources";
it("preserves exact amounts, language and evidence", () => {
  expect(guidedResult(source.replaceAll("\n", "\r\n"))).toEqual({
    status: "found",
    headline: "Compare lending rates",
    facts: ["100.003012 USDC", "The rate can change."],
    details: "Sources",
  });
});
it.each([
  "~~~\n" + source + "\n~~~",
  "> " + source,
  source.replace("found", "verified"),
  source.replace("100.003012", "{{out:t1/r0}}"),
  source.replace("USDC", "\u202eUSDC"),
  source.replace("USDC", "[BTC](foo)"),
  source.replace("USDC", "X".repeat(150)),
  source.replace("\n\nSources", "\n- Extra fact"),
])("keeps untrusted or oversized summaries in the normal renderer", (text) => {
  expect(guidedResult(text)).toBeUndefined();
});

it("does not turn a code sample in details into a live action", () => {
  expect(
    guidedResult(source.replace("Sources", "    {{offer_sign_in}}"))?.details,
  ).toBe("    {{offer_sign_in}}");
});
