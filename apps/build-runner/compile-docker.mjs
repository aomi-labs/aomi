// Production HTTP contract. Run: node apps/build-runner/compile-docker.mjs IMAGE
// Each request gets a fresh offline container; no account/provider credentials.
import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
const image = process.argv[2];
assert.ok(image, "Pass the production runner image tag");
function docker(args, input) {
  const result = spawnSync("docker", args, {
    input,
    encoding: "utf8",
    maxBuffer: 20 * 1024 * 1024,
    timeout: 180000,
  });
  assert.equal(result.status, 0, result.stderr || result.error?.message);
  return result.stdout.trim();
}
const draft = {
  publisher: "builder-1",
  name: "quote-review",
  version: "1.2.3",
  description: "Production HTTP contract",
  skill: "Keep the original wording.",
};
const rust = `#[derive(serde::Deserialize, schemars::JsonSchema)]
pub struct LookupArgs { query: String }
#[derive(serde::Serialize, schemars::JsonSchema)]
pub struct LookupReply { query: String }
pub struct Lookup;
impl aomi_sdk::Tool for Lookup {
 const NAME: &'static str = "lookup";
 const DESCRIPTION: &'static str = "Return the query.";
 type Args = LookupArgs;
 fn output_schema() -> serde_json::Value { aomi_sdk::output_schema::<LookupReply>() }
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
const requestCode = `const body = await Bun.stdin.text();
const response = await fetch("http://127.0.0.1:8080/compile", { method: "POST", headers: { authorization: "Bearer " + process.env.AOMI_RUN_CAPABILITY, "content-type": "application/json" }, body });
console.log(JSON.stringify({status: response.status, headers: Object.fromEntries(response.headers), body: Buffer.from(await response.arrayBuffer()).toString("base64")}));`;
function compileOnce(input) {
  const capability = randomUUID();
  const id = docker([
    "run",
    "--detach",
    "--network=none",
    "--env",
    "AOMI_COMPILE_ONLY=1",
    "--env",
    "AOMI_RUN_ID=" + randomUUID(),
    "--env",
    "AOMI_RUN_CAPABILITY=" + capability,
    "--env",
    "AOMI_RUN_EXPIRES=" + (Date.now() + 180000),
    image,
    "bun",
    "/workspace/container.ts",
  ]);
  try {
    docker([
      "exec",
      id,
      "bun",
      "-e",
      `for(let i=0;i<60;i++){try{const r=await fetch('http://127.0.0.1:8080/compile',{method:'POST'});if(r.status!==403)throw Error('authorization check failed');process.exit(0)}catch{}await Bun.sleep(100)}process.exit(1)`,
    ]);
    const response = JSON.parse(
      docker(
        ["exec", "-i", id, "bun", "-e", requestCode],
        JSON.stringify(input),
      ),
    );
    const bytes = Buffer.from(response.body, "base64");
    const repeated = JSON.parse(
      docker(
        ["exec", "-i", id, "bun", "-e", requestCode],
        JSON.stringify(input),
      ),
    );
    assert.equal(repeated.status, 409, "one compile per container");
    return new Response(bytes, {
      status: response.status,
      headers: response.headers,
    });
  } finally {
    docker(["rm", "--force", id]);
  }
}

// Local integration harness. Bun loads the actual service credential and
// envelope handler. Docker stands in for the private Cloudflare binding.
if (process.argv.includes("--serve")) {
  const { serviceCompileRequest } = await import("../edge/src/build/runner.ts");
  const secret = process.env.BUILD_COMPILE_SECRET;
  assert.ok(secret?.length >= 32, "Set a temporary local compiler credential");
  const env = {
    BUILD_COMPILE_SECRET: secret,
    BUILD_RUNNER: {
      async fetch(request) {
        assert.equal(new URL(request.url).pathname, "/compile");
        assert.ok(
          request.headers.get("x-aomi-build-owner")?.startsWith("account:"),
        );
        return compileOnce(await request.json());
      },
    },
  };
  Bun.serve({
    hostname: "127.0.0.1",
    port: Number(process.env.PORT || 18691),
    idleTimeout: 150,
    async fetch(request) {
      if (new URL(request.url).pathname !== "/api/_internal/build/compile")
        return new Response(null, { status: 404 });
      try {
        return await serviceCompileRequest(request, { env });
      } catch (error) {
        return new Response(null, { status: error.status ?? 500 });
      }
    },
  });
} else {
  for (const [name, input, tests] of [
    ["skill-only", draft, 0],
    ["rust-pass", { ...draft, rust, fixture }, 1],
    [
      "rust-fixture-fail",
      {
        ...draft,
        rust,
        fixture: { ...fixture, expect: { data: { query: "wrong" } } },
      },
      null,
    ],
  ]) {
    const result = compileOnce(input);
    const response = {
      status: result.status,
      headers: Object.fromEntries(result.headers),
    };
    const bytes = Buffer.from(await result.arrayBuffer());
    if (tests === null) {
      assert.equal(response.status, 422);
      assert.equal(response.headers["x-aomi-digest"], undefined);
      assert.ok(bytes.length <= 8192, "backend diagnostic limit");
      assert.equal(typeof JSON.parse(bytes).error, "string");
    } else {
      assert.equal(response.status, 200, bytes.toString());
      assert.equal(response.headers["x-aomi-tests"], String(tests));
      assert.equal(response.headers["content-type"], "application/x-tar");
      assert.equal(response.headers["cache-control"], "no-store");
      assert.ok(
        bytes.length > 0 && bytes.length <= 4194304,
        "backend bundle limit",
      );
      assert.equal(
        response.headers["x-aomi-digest"],
        createHash("sha256").update(bytes).digest("hex"),
      );
      assert.ok(bytes.includes(Buffer.from(draft.skill)));
    }
    console.log(
      JSON.stringify({
        case: name,
        status: response.status,
        tests: response.headers["x-aomi-tests"] ?? null,
        bytes: bytes.length,
        network: "none",
      }),
    );
  }
}
