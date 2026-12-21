import { expect, test } from "bun:test";
import { compile } from "./compile";

const draft = {
  publisher: "builder-1",
  name: "quote-review",
  description: 'Review "quotes" and symbols like $&.',
  version: "1.2.3",
  skill: "Keep the original wording.",
};
const build = (input: unknown) =>
  compile(
    new Request("http://runner/compile", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  );

test("rejects path input and incomplete tool drafts before starting a build", async () => {
  for (const fields of [
    { name: "../outside" },
    { publisher: "../outside" },
    { rust: "fn main() {}" },
    { skill: " " },
  ]) {
    expect((await build({ ...draft, ...fields })).status).toBe(422);
  }
});

test("the image packs a skill with the pinned CLI engine", async () => {
  const response = await build(draft);
  expect(response.status).toBe(200);
  expect(response.headers.get("x-aomi-tests")).toBe("0");
  expect(response.headers.get("x-aomi-digest")).toMatch(/^[a-f0-9]{64}$/);
  expect(await response.text()).toContain(draft.skill);
});
