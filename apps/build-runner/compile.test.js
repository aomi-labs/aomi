import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
// Container runtime is available only in Workers; exercise admission with a runtime stub.
const source = (await readFile(new URL("./index.js", import.meta.url), "utf8"))
  .replace(/^import .*;\n/gm, "")
  .replace('export { ContainerProxy } from "@cloudflare/containers";', "");
const { default: worker, BuildRun } = await import("data:text/javascript;base64," + Buffer.from("class Container {}\nclass Request extends globalThis.Request { constructor(url, init) { super(url, {...init, duplex: 'half'}); } }\n" + source).toString("base64"));
const request = (owner = "account:one") => new Request("https://runner/compile", { method: "POST", headers: { "x-aomi-build-owner": owner }, body: "{}" });
test("compile requests share one durable object per owner across worker calls", async () => {
  const names = [];
  const env = { RUNS: { getByName(name) { names.push(name); return { fetch: async () => new Response() }; } } };
  await worker.fetch(request(), env);
  await worker.fetch(request(), env);
  await worker.fetch(request("account:two"), env);
  assert.equal(names[0], names[1]);
  assert.notEqual(names[0], names[2]);
});
test("persistent admission rejects overlap and releases after offline container cleanup", async () => {
  const values = new Map();
  const storage = { get: async k => values.get(k), put: async (k,v) => values.set(k,v), delete: async k => values.delete(k) };
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  const run = new BuildRun();
  run.ctx = { storage };
  run.startAndWaitForPorts = async options => { assert.equal(options.startOptions.enableInternet, false); await pending; };
  run.containerFetch = async () => new Response('{"ok":true}');
  let destroyed = false;
  run.destroy = async () => { destroyed = true; };
  const first = run.fetch(request());
  await new Promise(resolve => setImmediate(resolve));
  assert.equal((await run.fetch(request())).status, 429);
  release();
  assert.equal((await first).status, 200);
  assert.equal(destroyed, true);
  assert.equal(values.has("compileBusy"), false);
});

test("an evicted request is recovered by stopping its container before a fresh compile", async () => {
  const values = new Map([["compileBusy", true]]);
  const run = new BuildRun();
  run.ctx = { storage: { get: async k => values.get(k), put: async (k,v) => values.set(k,v), delete: async k => values.delete(k) } };
  const calls = [];
  run.destroy = async () => { calls.push("destroy"); };
  run.startAndWaitForPorts = async () => { calls.push("start"); };
  run.containerFetch = async () => { calls.push("compile"); return new Response("result"); };
  assert.equal(await (await run.fetch(request())).text(), "result");
  assert.deepEqual(calls, ["destroy", "start", "compile", "destroy"]);
  assert.equal(values.has("compileBusy"), false);
});

test("failed orphan cleanup never starts another compiler and remains recoverable", async () => {
  const values = new Map([["compileBusy", true]]);
  const run = new BuildRun();
  run.ctx = { storage: { get: async k => values.get(k), put: async (k,v) => values.set(k,v), delete: async k => values.delete(k) } };
  run.destroy = async () => { throw new Error("cannot stop"); };
  run.startAndWaitForPorts = assert.fail;
  await assert.rejects(run.fetch(request()), /cannot stop/);
  assert.equal(values.get("compileBusy"), true);
  assert.equal(run.compileActive, false);
  run.destroy = async () => {};
  run.startAndWaitForPorts = async () => {};
  run.containerFetch = async () => new Response("recovered");
  assert.equal(await (await run.fetch(request())).text(), "recovered");
});

test("chunked compiler output is bounded and the container destroyed on overflow", async () => {
  const run = new BuildRun();
  run.ctx = { storage: { get: async () => false, put: async () => {}, delete: async () => {} } };
  run.startAndWaitForPorts = async () => {};
  let stopped = 0;
  run.destroy = async () => { stopped++; };
  for (const [status, limit] of [[200, 10 * 1024 * 1024], [422, 8192]]) {
    run.containerFetch = async () => new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(limit));
        controller.enqueue(new Uint8Array(1));
        controller.close();
      },
    }), { status });
    await assert.rejects(run.fetch(request()), /size limit/);
    assert.equal(run.compileActive, false);
  }
  assert.equal(stopped, 2);
});
