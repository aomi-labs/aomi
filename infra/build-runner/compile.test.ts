import { createHash } from "node:crypto";
import { expect, test } from "bun:test";
import { compile, compileFailure } from "./compile";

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

test("rejects path input and incomplete tool drafts in the engine", async () => {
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
  const bytes = Buffer.from(await response.arrayBuffer());
  expect(response.headers.get("x-aomi-digest")).toBe(
    createHash("sha256").update(bytes).digest("hex"),
  );
  expect(bytes.toString()).toContain(draft.skill);
});

const rust = `#[derive(serde::Deserialize, schemars::JsonSchema)]
pub struct LookupArgs {
    query: String,
}

#[derive(serde::Serialize, schemars::JsonSchema)]
pub struct LookupReply {
    query: String,
}

pub struct Lookup;

impl aomi_sdk::Tool for Lookup {
    const NAME: &'static str = "lookup";
    const DESCRIPTION: &'static str = "Return the query for review.";
    type Args = LookupArgs;

    fn output_schema() -> serde_json::Value {
        aomi_sdk::output_schema::<LookupReply>()
    }

    async fn run(args: LookupArgs, _ctx: &aomi_sdk::Ctx) -> aomi_sdk::Result<aomi_sdk::Outcome> {
        Ok(aomi_sdk::Outcome::data(LookupReply { query: args.query }))
    }
}

aomi_sdk::package!(Lookup);`;
const fixture = {
  tool: "lookup",
  args: { query: "hello" },
  expect: { data: { query: "hello" } },
};

test(
  "returns the tested Rust archive and refuses a failing fixture",
  async () => {
    const response = await build({ ...draft, rust, fixture });
    if (!response.ok) throw new Error(await response.text());
    expect(response.headers.get("x-aomi-tests")).toBe("1");
    const bytes = Buffer.from(await response.arrayBuffer());
    expect(response.headers.get("x-aomi-digest")).toBe(
      createHash("sha256").update(bytes).digest("hex"),
    );

    const failed = await build({
      ...draft,
      rust,
      fixture: { ...fixture, expect: { data: { query: "wrong" } } },
    });
    expect(failed.status).toBe(422);
    expect(failed.headers.get("x-aomi-digest")).toBeNull();
    expect(await failed.json()).toMatchObject({
      error: expect.stringMatching(/failed/i),
    });
  },
  process.env.AOMI_BAKE_TARGET ? 620000 : 190000,
);

test("a missing compiler is a service failure with no internal details", async () => {
  const original = process.env.AOMI_BUILD_CORE;
  try {
    process.env.AOMI_BUILD_CORE = "/missing/private/compiler";
    const response = await build(draft);
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "compiler_unavailable" });
  } finally {
    if (original === undefined) delete process.env.AOMI_BUILD_CORE;
    else process.env.AOMI_BUILD_CORE = original;
  }
});

test("compilation timeouts and excessive output require a source edit", async () => {
  for (const [failure, reason] of [
    [{ killed: true, signal: "SIGTERM" }, /time limit/i],
    [{ code: "ERR_CHILD_PROCESS_STDIO_MAXBUFFER" }, /512 KiB/],
  ] as const) {
    const response = compileFailure(failure);
    expect(response.status).toBe(422);
    expect((await response.json()).error).toMatch(reason);
  }
  expect(compileFailure({ killed: false, signal: "SIGKILL" }).status).toBe(503);
});

test("structured diagnostics keep source locations without sandbox paths", async () => {
  const response = compileFailure({
    stdout: JSON.stringify({
      error: { message: "error at /tmp/build-123/.tmp4/probe/src/lib.rs:2:10" },
      cases: [{ result: "fail", message: "see /workspace/sdk/src/ctx.rs:5" }],
    }),
  });
  expect(response.status).toBe(422);
  expect(await response.json()).toEqual({
    error: "error at lib.rs:2:10 — see ctx.rs:5",
  });
});
