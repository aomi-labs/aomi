// @vitest-environment node
import { Readable } from "node:stream";
import { execFile } from "node:child_process";
import { createServer } from "node:http";
import { promisify } from "node:util";
import {
  chmodSync,
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const STATE = vi.hoisted(() => {
  const path = `${process.env.TMPDIR ?? "/tmp"}/aomi-release-test-${process.pid}`;
  process.env.AOMI_STATE_DIR = path;
  return path;
});

import { main } from "./app";

/** The real `aomi-build-core` and the official packages, when present. */
const BUILT_CORE = process.env.AOMI_BUILD_CORE;
const SDK =
  process.env.AOMI_SDK_DIR ??
  resolve(import.meta.dirname, "../../../../aomi-sdk");
const OFFICIAL =
  process.env.AOMI_PACKAGES_DIR ?? join(SDK, "spec/tests/fixtures");

const BUILD = "https://build.example";
const CHAT = "https://chat.example";
const KEY = "aomi_key_test";

type Sent = {
  method: string;
  path: string;
  auth: string | null;
  type: string | null;
  redirect: RequestRedirect;
  body: Uint8Array;
};
let sent: Sent[];
let answers: Record<string, Response | (() => Response)>;
let root: string;

/** Each member's name and bytes, from a ustar archive. */
function untar(archive: Uint8Array): Record<string, Buffer> {
  const members: Record<string, Buffer> = {};
  const text = new TextDecoder();
  for (let offset = 0; archive[offset]; ) {
    const name = text
      .decode(archive.subarray(offset, offset + 100))
      .replace(/\0.*$/s, "");
    const size = parseInt(
      text.decode(archive.subarray(offset + 124, offset + 135)),
      8,
    );
    members[name] = Buffer.from(
      archive.subarray(offset + 512, offset + 512 + size),
    );
    offset += 512 + Math.ceil(size / 512) * 512;
  }
  return members;
}

async function cli(...argv: string[]) {
  let stdout = "";
  let stderr = "";
  vi.spyOn(process.stdout, "write").mockImplementation(
    (chunk) => ((stdout += String(chunk)), true),
  );
  vi.spyOn(process.stderr, "write").mockImplementation(
    (chunk) => ((stderr += String(chunk)), true),
  );
  const code = await main(argv);
  vi.restoreAllMocks();
  return { code, stdout, stderr };
}

/** Each line of `--json` output, parsed. */
const lines = (stdout: string) =>
  stdout
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));

const write = (path: string, text: string) => {
  mkdirSync(join(root, path, ".."), { recursive: true });
  writeFileSync(join(root, path), text);
};

const builtWith = {
  bundle_format: 1,
  build_core: "8.0.0",
  build_core_rev: "abc123",
  sdk: "8.0.0",
  interfaces: ["aomi:package/types@2.0.0"],
};
const builtLine = "built with build-core 8.0.0 · SDK 8.0.0 · needs engine ^2.0";

const release = (number: number) => ({
  number,
  digest: `sha256:${number}`,
  size: 1,
  version: `1.${number + 1}.0`,
  engine: "^2.0",
  built_with: builtWith,
  envelope_hash: "sha256:e",
  tools: ["price"],
  status: "published",
  created_at: "2026-11-16T00:00:00Z",
});

beforeEach(() => {
  sent = [];
  answers = {};
  root = mkdtempSync(join(tmpdir(), "aomi-publish-"));
  process.env.AOMI_BUILDER_KEY = KEY;
  process.env.AOMI_BUILD_URL = BUILD;
  delete process.env.GITHUB_SHA;
  delete process.env.GITHUB_REPOSITORY;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init);
      const url = new URL(request.url);
      const key = `${request.method} ${url.pathname}`;
      sent.push({
        method: request.method,
        path: url.origin + url.pathname,
        auth: request.headers.get("authorization"),
        type: request.headers.get("content-type"),
        redirect: request.redirect,
        body: new Uint8Array(await request.arrayBuffer()),
      });
      const answer = answers[key];
      if (!answer)
        return Response.json({ error: `unexpected ${key}` }, { status: 500 });
      return typeof answer === "function" ? answer() : answer.clone();
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.AOMI_BACKEND_URL;
  rmSync(STATE, { recursive: true, force: true });
  rmSync(root, { recursive: true, force: true });
});

const packageYaml = (name: string) => `package:
  name: ${name}
  display_name: ${name}
  description: Prices
  version: 1.4.0
  engine: ^2.0
  skills:
    - { id: quote, path: skills/quote.md, description: Quotes }
`;

describe("aomi build", () => {
  beforeEach(() => {
    write(
      "aomi.yaml",
      `project:
  publisher: alice
packages:
  - packages/price
agents:
  - name: hoodit
    voice: agents/hoodit.md
    display_name: Hoodit
    packages: [alice/price]
    chains: [evm]
    model_cost: builder
    audience: public
`,
    );
    write("agents/hoodit.md", "Be brief.");
    write("packages/price/aomi.yaml", packageYaml("price"));
    write(
      "packages/price/icon.svg",
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"/>',
    );
    write("packages/price/skills/quote.md", "# Quote");
    write("packages/price/guards.json", "{}");
    write("packages/price/README.md", "not a member");
    write("price.wasm", "\0asm");
    // A stand-in core: logs each call, lists a root's package paths and
    // agents, names a package after its folder, refuses the manifest of a
    // folder called `bad` and packs a fixed bundle, except for `broken`.
    write(
      "core.cjs",
      String.raw`#!/usr/bin/env node
const fs = require("node:fs");
const { basename, join } = require("node:path");
const args = process.argv.slice(2);
const dir = args[0] === "build" ? args[2] : args[1];
const name = basename(dir);
fs.appendFileSync(__dirname + "/core.log", JSON.stringify(args) + "\n");
const answer = (value) => process.stdout.write(JSON.stringify(value) + "\n");
if (args.includes("--lookup"))
  fs.copyFileSync(args[args.indexOf("--lookup") + 1], __dirname + "/lookup.json");
const canned = fs.existsSync(__dirname + "/canned.json")
  ? JSON.parse(fs.readFileSync(__dirname + "/canned.json", "utf8"))[args[0]]
  : undefined;
if (canned) {
  answer(canned);
  process.exit(canned.error ? 1 : 0);
}
if (args[0] === "manifest") {
  const text = fs.readFileSync(join(args[1], "aomi.yaml"), "utf8");
  const packages = [...text.matchAll(/^  - (packages\/[^\s]+)$/gm)].map(([, path]) =>
    basename(path) === "bad"
      ? { path, error: "manifest_invalid: aomi.yaml: bad" }
      : { path, package: basename(path), contracts: false },
  );
  const agents = [...text.matchAll(/^  - name: (.+)(?:\n    voice: (.+))?/gm)];
  answer({
    publisher: text.match(/^  publisher: (.+)$/m)?.[1],
    packages,
    agents: agents.map(([, name, voice]) => ({ name, voice: voice ?? null })),
  });
  process.exit(0);
}
if (args[0] === "build" && args.includes("--no-build") && !args.includes("--wasm") && fs.existsSync(join(dir,"src"))) {
  answer({ error: { code: "usage", message: "--no-build needs --wasm " + name + "=<path>", phase: "build" } });
  process.exit(1);
}
if (args[0] === "build" && name === "broken") {
  answer({ error: { code: "bundle_invalid", phase: "pack", message: "skills/x.md: missing" } });
  process.exit(1);
}
if (args[0] === "build" && args.includes("--out")) {
  fs.writeFileSync(
    args[args.indexOf("--out") + 1],
    "bundle",
  );
  answer({ digest: "sha256:b" });
  process.exit(0);
}
answer({});
`,
    );
    chmodSync(join(root, "core.cjs"), 0o755);
    process.env.AOMI_BUILD_CORE = join(root, "core.cjs");
  });

  afterEach(() => {
    if (BUILT_CORE) process.env.AOMI_BUILD_CORE = BUILT_CORE;
    else delete process.env.AOMI_BUILD_CORE;
  });

  it.each(["hoodit", "alice/hoodit"])(
    "resolves %s for release history and promotion inside a project",
    async (name) => {
      const path = "/api/build/agents/alice%2Fhoodit";
      answers[`GET ${path}/releases`] = Response.json({
        agent: "alice/hoodit",
        live: null,
        releases: [],
      });
      answers[`POST ${path}/promote`] = Response.json({
        agent: "alice/hoodit",
        live: 1,
      });
      vi.spyOn(process, "cwd").mockReturnValue(root);
      expect((await cli("build", "releases", "agent", name)).code).toBe(0);
      vi.spyOn(process, "cwd").mockReturnValue(root);
      expect((await cli("build", "promote", "agent", name, "1")).code).toBe(0);
    },
  );

  it("lists and unlists through the package listing route", async () => {
    for (const [command, listed] of [
      ["list", true],
      ["unlist", false],
    ] as const) {
      answers["PUT /api/build/packages/price/listing"] = Response.json({
        package: "alice/price",
        listed,
        listing: listed ? "listed" : "unlisted",
      });
      expect((await cli("build", command, "price")).code).toBe(0);
      expect(JSON.parse(Buffer.from(sent.at(-1)!.body).toString())).toEqual({
        listed,
      });
    }
  });

  it("archives and restores packages and agents", async () => {
    for (const [command, archived] of [
      ["archive", true],
      ["restore", false],
    ] as const) {
      answers["PUT /api/build/agents/alice%2Fsaver/archive"] = Response.json({
        agent: "alice/saver",
        status: archived ? "inactive" : "active",
      });
      const result = await cli("build", command, "agent", "alice/saver");
      expect(result.code, result.stderr).toBe(0);
      expect(result.stdout).toContain(`saver is ${command}d`);
      expect(JSON.parse(Buffer.from(sent.at(-1)!.body).toString())).toEqual({
        archived,
      });
    }
  });

  it("replaces an agent's extra sites, and clears them only when asked", async () => {
    answers["PUT /api/build/agents/saver/sites"] = Response.json({
      sites: ["https://a.example"],
    });
    const set = await cli("build", "sites", "saver", "https://a.example");
    expect(set.stdout).toBe("https://a.example\n");
    answers["PUT /api/build/agents/saver/sites"] = Response.json({ sites: [] });
    await cli("build", "sites", "saver", "--clear");
    expect(JSON.parse(Buffer.from(sent.at(-1)!.body).toString())).toEqual({
      sites: [],
    });
    answers["GET /api/build/agents/saver"] = Response.json({
      agent: { sites: [] },
    });
    const shown = await cli("build", "sites", "saver");
    expect(sent.at(-1)!.method).toBe("GET");
    expect(shown.stdout).toContain("No sites");
  });

  it("prints the build guide that ships with the CLI", async () => {
    const { code, stdout } = await cli("build", "guide");
    expect(code).toBe(0);
    expect(stdout).toContain("name: aomi-build");
  });

  it("lists the package only after upload with publish --list", async () => {
    answers["POST /api/build/packages/alice%2Fprice/releases"] = Response.json({
      package: "alice/price",
      release: release(2),
      live: 2,
    });
    answers["PUT /api/build/packages/alice%2Fprice/listing"] = Response.json({
      package: "alice/price",
      listed: true,
      listing: "listed",
    });
    const result = await cli(
      "build",
      "publish",
      "--root",
      root,
      "--package",
      "price",
      "--no-build",
      "--list",
    );
    expect(result.code, result.stderr).toBe(0);
    expect(sent.map((r) => [r.method, new URL(r.path).pathname])).toEqual([
      ["POST", "/api/build/packages/alice%2Fprice/releases"],
      ["PUT", "/api/build/packages/alice%2Fprice/listing"],
    ]);
  });

  it("refuses a redirect on the bundle upload instead of following it", async () => {
    answers["POST /api/build/packages/alice%2Fprice/releases"] = new Response(
      null,
      {
        status: 307,
        headers: { location: "https://elsewhere.example/upload" },
      },
    );
    answers["POST /api/build/agents/alice%2Fhoodit/releases"] = Response.json(
      {
        agent: "alice/hoodit",
        release: { number: 1, digest: "sha256:c", created_at: "now" },
        live: null,
      },
      { status: 201 },
    );
    const { code, stderr } = await cli(
      "build",
      "publish",
      "--root",
      root,
      "--no-build",
      "--wasm",
      `price=${join(root, "price.wasm")}`,
    );
    expect(code).toBe(1);
    expect(stderr).toContain(
      `price: Not uploaded: ${BUILD} answered the upload with a redirect`,
    );
    const [upload, ...rest] = sent;
    expect(upload).toMatchObject({
      path: `${BUILD}/api/build/packages/alice%2Fprice/releases`,
      redirect: "manual",
    });
    // The agent's JSON publish is untouched.
    expect(rest.map(({ redirect }) => redirect)).toEqual(["follow"]);
    expect(sent.map(({ path }) => path)).not.toContain(
      "https://elsewhere.example/upload",
    );
  });

  it("packs and checks with aomi-build-core, uploads that bundle, then publishes the agent with its voice", async () => {
    answers["POST /api/build/packages/alice%2Fprice/releases"] = Response.json(
      { package: "alice/price", release: release(3), live: 2, verified: false },
      { status: 201 },
    );
    answers["POST /api/build/agents/alice%2Fhoodit/releases"] = Response.json(
      {
        agent: "alice/hoodit",
        release: { number: 1, digest: "sha256:c", created_at: "now" },
        live: null,
      },
      { status: 201 },
    );
    const { code, stdout, stderr } = await cli(
      "build",
      "publish",
      "--root",
      root,
      "--no-build",
      "--wasm",
      `price=${join(root, "price.wasm")}`,
    );
    expect(stderr).toBe("");
    expect(code).toBe(0);

    const [upload, agent] = sent;
    expect(upload).toMatchObject({
      method: "POST",
      path: `${BUILD}/api/build/packages/alice%2Fprice/releases`,
      auth: `Bearer ${KEY}`,
      type: "application/x-tar",
    });
    expect(new TextDecoder().decode(upload!.body)).toBe("bundle");
    const calls = readFileSync(join(root, "core.log"), "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as string[]);
    const bundle = calls[1]!.at(-1)!;
    expect(calls).toEqual([
      ["manifest", root],
      [
        "build",
        "--dir",
        join(root, "packages/price"),
        "--no-build",
        "--wasm",
        join(root, "price.wasm"),
        "--out",
        bundle,
      ],
    ]);
    expect(existsSync(bundle)).toBe(false);
    expect(agent!.path).toBe(
      `${BUILD}/api/build/agents/alice%2Fhoodit/releases`,
    );
    expect(JSON.parse(new TextDecoder().decode(agent!.body))).toEqual({
      root: expect.stringContaining("name: hoodit"),
      files: { "agents/hoodit.md": "Be brief." },
    });
    expect(sent).toHaveLength(2);
    expect(stdout).toContain(
      `published alice/price 1.4.0 (release 3, sha256:3) · live 2\n${builtLine}`,
    );
    expect(stdout).not.toContain(KEY);
  });

  it.runIf(BUILT_CORE)(
    "publishes text through the built CLI and its platform dependency",
    async () => {
      const platform = `@aomi-labs/build-core-${process.platform}-${process.arch}`;
      const modules = join(root, "node_modules");
      const bin = join(modules, platform, "bin");
      mkdirSync(bin, { recursive: true });
      copyFileSync(BUILT_CORE!, join(bin, "aomi-build-core"));
      const uploads: Buffer[] = [];
      const server = createServer(async (req, res) => {
        if (
          req.method !== "POST" ||
          req.url !== "/api/build/packages/alice%2Fprice/releases"
        ) {
          res.writeHead(404).end();
          return;
        }
        const body = [];
        for await (const chunk of req) body.push(chunk);
        uploads.push(Buffer.concat(body));
        res.writeHead(201, { "content-type": "application/json" }).end(
          JSON.stringify({
            package: "alice/price",
            release: release(1),
            live: null,
            verified: false,
          }),
        );
      });
      await new Promise<void>((resolve) =>
        server.listen(0, "127.0.0.1", resolve),
      );
      try {
        const { port } = server.address() as import("node:net").AddressInfo;
        const { stdout } = await promisify(execFile)(
          process.execPath,
          [
            resolve(import.meta.dirname, "../dist/bin.js"),
            "build",
            "publish",
            "--root",
            root,
            "--package",
            "price",
          ],
          {
            env: {
              ...process.env,
              AOMI_BUILD_CORE: "",
              NODE_PATH: modules,
              AOMI_BUILD_URL: `http://127.0.0.1:${port}`,
            },
          },
        );
        expect(stdout).toContain("published alice/price 1.2.0 (release 1");
        expect(uploads).toHaveLength(1);
        expect(Object.keys(untar(uploads[0]!)).sort()).toEqual([
          "aomi.yaml",
          "provenance.json",
          "skills/quote.md",
        ]);
      } finally {
        server.close();
      }
    },
  );

  it("text_only_package_publishes_without_wasm", async () => {
    answers["POST /api/build/packages/alice%2Fprice/releases"] = Response.json(
      {
        package: "alice/price",
        release: release(1),
        live: null,
        verified: false,
      },
      { status: 201 },
    );
    // No `src/`: nothing to build, and the bundle has no component.
    const { code, stderr } = await cli(
      "build",
      "publish",
      "--root",
      root,
      "--package",
      "price",
    );
    expect(stderr).toBe("");
    expect(code).toBe(0);
    const [, pack] = readFileSync(join(root, "core.log"), "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as string[]);
    expect(pack).toEqual([
      "build",
      "--dir",
      join(root, "packages/price"),
      "--out",
      pack!.at(-1),
    ]);
    expect(sent).toHaveLength(1);

    // With `src/`, a package needs its component.
    write("packages/price/src/lib.rs", "");
    const built = await cli(
      "build",
      "publish",
      "--root",
      root,
      "--package",
      "price",
      "--no-build",
    );
    expect(built.code).toBe(1);
    expect(built.stderr).toBe(
      "error: price: --no-build needs --wasm price=<path>\n",
    );
    expect(sent).toHaveLength(1);
  });

  it("publishes each selected package that packs, prints each success as it goes, and reports the rest", async () => {
    write(
      "aomi.yaml",
      `packages:
  - packages/price
  - packages/broken
  - packages/coded
agents:
  - name: hoodit
`,
    );
    write("packages/broken/aomi.yaml", packageYaml("broken"));
    write("packages/coded/src/lib.rs", "");
    answers["POST /api/build/packages/price/releases"] = Response.json(
      { package: "alice/price", release: release(1), live: null },
      { status: 201 },
    );
    answers["POST /api/build/agents/hoodit/releases"] = Response.json(
      { code: "agent_invalid", message: "agent hoodit: unknown tool" },
      { status: 422 },
    );
    const { code, stdout, stderr } = await cli(
      "build",
      "publish",
      "--root",
      root,
      "--package",
      "price",
      "--package",
      "broken",
      "--package",
      "coded",
      "--agent",
      "hoodit",
      "--no-build",
      "--json",
    );
    expect(code).toBe(1);
    const [published, failures] = lines(stdout);
    expect(published).toMatchObject({ package: "alice/price" });
    expect(failures).toEqual({
      failed: [
        {
          kind: "package",
          name: "broken",
          phase: "pack",
          message: "bundle_invalid: skills/x.md: missing",
        },
        {
          kind: "package",
          name: "coded",
          phase: "build",
          message: "--no-build needs --wasm coded=<path>",
        },
        {
          kind: "agent",
          name: "hoodit",
          phase: "upload",
          message: "agent_invalid: agent hoodit: unknown tool",
        },
      ],
    });
    expect(stderr).toBe(
      [
        "error: broken: bundle_invalid: skills/x.md: missing",
        "coded: --no-build needs --wasm coded=<path>",
        "hoodit: agent_invalid: agent hoodit: unknown tool",
        "",
      ].join("\n"),
    );
    expect(sent.map((request) => request.path)).toEqual([
      `${BUILD}/api/build/packages/price/releases`,
      `${BUILD}/api/build/agents/hoodit/releases`,
    ]);
    // Each package invokes the pipeline once; an agent-only publish reads no package.
    const packs = readFileSync(join(root, "core.log"), "utf8")
      .split("\n")
      .filter((line) => line.startsWith('["build","--dir"'));
    expect(packs).toHaveLength(3);
    rmSync(join(root, "core.log"));
    answers["POST /api/build/agents/hoodit/releases"] = Response.json(
      {
        agent: "alice/hoodit",
        release: { number: 1, digest: "sha256:c", created_at: "now" },
        live: null,
      },
      { status: 201 },
    );
    const agent = await cli(
      "build",
      "publish",
      "--root",
      root,
      "--agent",
      "hoodit",
    );
    expect(agent.code).toBe(0);
    expect(readFileSync(join(root, "core.log"), "utf8")).toBe(
      `${JSON.stringify(["manifest", root])}\n`,
    );
  });

  it("leaves manifests to aomi-build-core and publishes the others when one does not pack", async () => {
    write(
      "aomi.yaml",
      `packages:
  - packages/price
  - packages/aave
  - packages/bad
`,
    );
    write("packages/aave/aomi.yaml", "package: { name: aave }\n");
    write("packages/bad/aomi.yaml", "package: {}\n");
    for (const name of ["price", "aave"])
      answers[`POST /api/build/packages/${name}/releases`] = Response.json(
        { package: `alice/${name}`, release: release(1), live: null },
        { status: 201 },
      );
    const { code, stdout, stderr } = await cli(
      "build",
      "publish",
      "--root",
      root,
    );
    expect(stdout).toContain("published alice/price 1.2.0 (release 1");
    expect(stdout).toContain("published alice/aave 1.2.0 (release 1");
    expect(code).toBe(1);
    expect(stderr).toBe(
      "error: packages/bad: manifest_invalid: aomi.yaml: bad\n",
    );
  });

  it("prints a refusal's code and exits non-zero", async () => {
    answers["POST /api/build/packages/alice%2Fprice/releases"] = Response.json(
      { code: "manifest_invalid", message: "contract must be 1" },
      { status: 422 },
    );
    const { code, stderr } = await cli(
      "build",
      "publish",
      "--root",
      root,
      "--package",
      "price",
      "--no-build",
      "--wasm",
      `price=${join(root, "price.wasm")}`,
    );
    expect(code).toBe(1);
    expect(stderr).toBe("error: price: manifest_invalid: contract must be 1\n");
    expect(sent).toHaveLength(1);
  });

  it("reports an upload whose promotion is refused, and the promotion as failed", async () => {
    answers["POST /api/build/packages/alice%2Fprice/releases"] = Response.json(
      { package: "alice/price", release: release(3), live: 2, verified: false },
      { status: 201 },
    );
    answers["POST /api/build/packages/alice%2Fprice/promote"] = Response.json(
      { code: "live_changed", message: "live is 4, not 2" },
      { status: 409 },
    );
    const flags = [
      "build",
      "publish",
      "--root",
      root,
      "--package",
      "price",
      "--promote",
      "--no-build",
      "--wasm",
      `price=${join(root, "price.wasm")}`,
    ];
    const text = await cli(...flags);
    expect(text.code).toBe(1);
    expect(text.stdout).toBe(
      `published alice/price 1.4.0 (release 3, sha256:3) · live 2\n${builtLine}\nnot live yet: \`aomi build promote price 3\` puts it in chats\n`,
    );
    expect(text.stderr).toBe("error: price: live_changed: live is 4, not 2\n");

    const { stdout } = await cli(...flags, "--json");
    const [published, failures] = lines(stdout);
    expect(published).toMatchObject({
      release: {
        number: 3,
        version: "1.4.0",
        engine: "^2.0",
        built_with: builtWith,
      },
      live: 2,
    });
    expect(failures).toEqual({
      failed: [
        {
          kind: "package",
          name: "price",
          phase: "promote",
          message: "live_changed: live is 4, not 2",
        },
      ],
    });
  });

  it.runIf(BUILT_CORE)(
    "continues publishing after a named package fails validation",
    async () => {
      process.env.AOMI_BUILD_CORE = BUILT_CORE;
      write(
        "aomi.yaml",
        "project: { publisher: alice }\npackages: [packages/price, packages/nodesc]\n",
      );
      write(
        "packages/nodesc/aomi.yaml",
        packageYaml("nodesc").replace("  description: Prices\n", ""),
      );
      write("packages/nodesc/skills/quote.md", "# Quote");
      answers["POST /api/build/packages/alice%2Fprice/releases"] =
        Response.json(
          { package: "alice/price", release: release(1), live: null },
          { status: 201 },
        );
      const { code, stdout } = await cli(
        "build",
        "publish",
        "--root",
        root,
        "--package",
        "price",
        "--package",
        "nodesc",
        "--json",
      );
      expect(code).toBe(1);
      const [published, failures] = lines(stdout);
      expect(published).toMatchObject({ package: "alice/price" });
      expect(failures.failed).toEqual([
        expect.objectContaining({
          kind: "package",
          name: "nodesc",
          phase: "build",
          message: expect.stringMatching(/^manifest_invalid: .*description/),
        }),
      ]);
      expect(sent.map((request) => request.path)).toEqual([
        `${BUILD}/api/build/packages/alice%2Fprice/releases`,
      ]);
    },
  );

  it("partial_publish_reports_moved_pointers", async () => {
    answers["POST /api/build/packages/alice%2Fprice/releases"] = Response.json(
      { package: "alice/price", release: release(3), live: 2, verified: false },
      { status: 201 },
    );
    answers["POST /api/build/packages/alice%2Fprice/promote"] = Response.json({
      package: "alice/price",
      live: 3,
    });
    answers["POST /api/build/agents/alice%2Fhoodit/releases"] = Response.json(
      { code: "agent_invalid", message: "agent hoodit: unknown tool" },
      { status: 422 },
    );
    const { code, stderr } = await cli(
      "build",
      "publish",
      "--root",
      root,
      "--promote",
      "--no-build",
      "--wasm",
      `price=${join(root, "price.wasm")}`,
    );
    expect(code).toBe(1);
    expect(stderr).toBe(
      [
        "error: hoodit: agent_invalid: agent hoodit: unknown tool",
        "These pointers moved before the failure:",
        "  package alice/price  live 3 (was 2)  undo: aomi build promote package alice/price 2",
        "",
      ].join("\n"),
    );
  });

  const log = () =>
    readFileSync(join(root, "core.log"), "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as string[]);

  it("migrate hands a 1.x folder to aomi-build-core migrate, with --out", async () => {
    const out = join(root, "converted");
    expect(
      (
        await cli(
          "build",
          "migrate",
          join(root, "packages/price"),
          "--out",
          out,
        )
      ).code,
    ).toBe(0);
    expect(log().at(-1)).toEqual([
      "migrate",
      join(root, "packages/price"),
      "--out",
      out,
    ]);
  });

  it.each([
    ["network", "Could not reach the registry"],
    ["missing", "No matching contract"],
    ["refused", "Unsupported revision"],
  ])(
    "explains a %s registry failure and offers a local file",
    async (failure, reason) => {
      answers["POST /v1/run"] = () => {
        if (failure === "network") throw new TypeError("fetch failed");
        if (failure === "missing")
          return Response.json({ value: { found: false }, builds: [] });
        return Response.json(
          { code: "invalid_request", reason: "Unsupported revision" },
          { status: 400 },
        );
      };
      const result = await cli(
        "build",
        "contracts",
        "add",
        "usdc",
        "0xa0b8",
        "--chain",
        "ethereum",
        "--root",
        root,
        "--package",
        "price",
      );
      expect(result.code).toBe(1);
      expect(result.stderr).toContain(reason);
      expect(result.stderr).toContain(
        "--file abi.json --address ethereum=0xa0b8",
      );
      expect(result.stderr).not.toContain("operation status");
      expect(sent).toHaveLength(1);
      expect(sent[0]!.auth).toBeNull();
      expect(existsSync(join(root, "lookup.json"))).toBe(false);
    },
  );

  it("contracts add looks an address up in Aomi's registry and hands the answer to aomi-build-core", async () => {
    mkdirSync(STATE, { recursive: true });
    writeFileSync(
      join(STATE, "cli.json"),
      JSON.stringify({ guest: { baseUrl: CHAT, token: "guest-token" } }),
    );
    process.env.AOMI_BACKEND_URL = CHAT;
    const found = {
      found: true,
      count: 1,
      contracts: [
        {
          address: "0xa0b8",
          chain_id: 1,
          abi: ["function approve(address,uint256)"],
        },
      ],
    };
    answers["POST /v1/run"] = Response.json({ value: found, builds: [] });

    const refused = await cli("build", "contracts", "add", "usdc", "0xa0b8");
    expect(refused.code).toBe(2);
    expect(refused.stderr).toContain("--chain");
    expect(sent).toHaveLength(0);

    const { code, stderr } = await cli(
      "build",
      "contracts",
      "add",
      "usdc",
      "0xa0b8",
      "--chain",
      "ethereum",
      "--root",
      root,
      "--package",
      "price",
    );
    expect(stderr).toBe("");
    expect(code).toBe(0);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.auth).toBeNull();
    expect(JSON.parse(new TextDecoder().decode(sent[0]!.body))).toMatchObject({
      revision: 1,
      code: 'return await tools["evm_get_contract"]({"address":"0xa0b8","chain_id":1,"mode":"abi","auto_resolve_proxy":true})',
    });
    expect(JSON.parse(readFileSync(join(root, "lookup.json"), "utf8"))).toEqual(
      found,
    );
    expect(log().at(-1)!.slice(0, 5)).toEqual([
      "contracts",
      "add",
      "usdc",
      "--package",
      join(root, "packages/price"),
    ]);
  });

  it.each([
    ["0xa0b8", "solana", "An EVM address needs an EVM chain"],
    [
      "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4",
      "base",
      "A Solana program id takes --chain solana",
    ],
  ])(
    "rejects a lookup on the wrong chain before calling the registry",
    async (address, chain, message) => {
      const result = await cli(
        "build",
        "contracts",
        "add",
        "label",
        address,
        "--chain",
        chain,
      );
      expect(result.code).toBe(2);
      expect(result.stderr).toContain(message);
      expect(sent).toHaveLength(0);
    },
  );

  it.each([{ chain: [] }, { chain: ["--chain", "solana"] }])(
    "contracts add looks a Solana program up ($chain)",
    async ({ chain }) => {
      process.env.AOMI_BACKEND_URL = CHAT;
      answers["POST /v1/run"] = Response.json({
        value: { programs: [] },
        builds: [],
      });
      const { code, stderr } = await cli(
        "build",
        "contracts",
        "add",
        "jup",
        "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4",
        ...chain,
        "--root",
        root,
        "--package",
        "price",
      );
      expect(stderr).toBe("");
      expect(JSON.parse(new TextDecoder().decode(sent[0]!.body))).toMatchObject(
        {
          revision: 1,
          code: 'return await tools["svm_get_program"]({"program_id":"JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4","mode":"idl"})',
        },
      );
      expect(code).toBe(0);
    },
  );

  it("pack writes each package's checked bundle to --out, and names an unknown package", async () => {
    const out = join(root, "dist");
    const packed = await cli("build", "pack", "--root", root, "--out", out);
    expect(packed.code).toBe(0);
    expect(packed.stdout).toBe(`price  ${join(out, "price.tar")}  sha256:b\n`);
    expect(readFileSync(join(out, "price.tar"), "utf8")).toBe("bundle");
    expect(log()).toEqual([
      ["manifest", root],
      [
        "build",
        "--dir",
        join(root, "packages/price"),
        "--pack-only",
        "--out",
        join(out, "price.tar"),
      ],
    ]);

    const unknown = await cli(
      "build",
      "pack",
      "--root",
      root,
      "--package",
      "nope",
    );
    expect(unknown.code).toBe(2);
    expect(unknown.stderr).toContain("nope is not a package of");
  });

  it.each([
    [409, "name_taken", "publisher belongs to another builder"],
    [
      409,
      "version_exists",
      "alice/price 1.4.0 is release 3 already; bump [package] version to publish different content",
    ],
    [
      422,
      "engine_unsupported",
      "engine ^2.0: this host serves aomi:package 1.0.0",
    ],
  ])(
    "prints the exact %s %s publish refusal",
    async (status, code, message) => {
      answers["POST /api/build/packages/alice%2Fprice/releases"] =
        Response.json({ code, message }, { status });
      const result = await cli(
        "build",
        "publish",
        "--root",
        root,
        "--package",
        "price",
      );
      expect(result).toMatchObject({
        code: 1,
        stderr: `error: price: ${code}: ${message}\n`,
      });
    },
  );

  it("surfaces the host's range warning when publishing an agent", async () => {
    const warning =
      "alice/price has no versioned release yet; the agent follows its live release until you publish it again";
    answers["POST /api/build/agents/alice%2Fhoodit/releases"] = Response.json({
      agent: "alice/hoodit",
      release: { number: 1, digest: "sha256:a" },
      live: null,
      warnings: [warning],
    });
    const args = ["build", "publish", "--agent", "hoodit", "--root", root];
    expect((await cli(...args)).stdout).toContain(`warning: ${warning}`);
    expect(lines((await cli(...args, "--json")).stdout)[0].warnings).toEqual([
      warning,
    ]);
  });

  it("checks a bundle and preserves the core's provenance in JSON", async () => {
    const checked = {
      release: {
        package: "price",
        version: "1.4.0",
        engine: "^2.0",
        provenance: builtWith,
        manifest: { package: { chains: ["svm:*", "evm", "base"] } },
      },
    };
    write("canned.json", JSON.stringify({ check: checked }));
    expect((await cli("build", "check", "price.tar")).stdout).toContain(
      `1.4.0 · ${builtLine}\nChains  All Solana chains, All EVM chains, Base`,
    );
    expect(
      lines((await cli("build", "check", "price.tar", "--json")).stdout),
    ).toEqual([checked]);
  });

  it("prints failed fixtures, staged legs and host checks before exiting 1", async () => {
    const report = {
      package: "price",
      version: "1.4.0",
      engine: "^2.0",
      provenance: builtWith,
      digest: "sha256:b",
      passed: 1,
      failed: 1,
      cases: [
        { case: "quote", result: "pass" },
        {
          case: "swap",
          result: "fail",
          message: "invalid transaction",
          legs: [
            { tx: 0, stage: "evm-stage-tx", result: "pass", rule: "router" },
            {
              tx: 1,
              stage: "evm-stage-tx",
              result: "host",
              notes: ["check token"],
            },
            {
              tx: 2,
              stage: "evm-stage-tx",
              result: "fail",
              notes: ["wrong spender"],
            },
          ],
        },
      ],
      host_checks: { publish: ["deployment rows"], stage: ["token owners"] },
      error: { code: "fixtures_failed", message: "1 of 2 cases failed: swap" },
    };
    write("canned.json", JSON.stringify({ build: report }));
    const result = await cli("build", "test", "--root", root);
    expect(result.code).toBe(1);
    expect(result.stdout.split("\n")).toEqual([
      "price  1 passed, 1 failed",
      `1.4.0 · ${builtLine}`,
      "pass  quote",
      "fail  swap  invalid transaction",
      "  tx 0  evm-stage-tx  pass  router",
      "  tx 1  evm-stage-tx  host  check token",
      "  tx 2  evm-stage-tx  fail  wrong spender",
      "legs  1 pass, 1 fail, 1 host",
      "checked only at publish",
      "  deployment rows",
      "checked only when staged",
      "  token owners",
      "",
    ]);
    expect(
      lines((await cli("build", "test", "--root", root, "--json")).stdout),
    ).toEqual([report]);
    expect(result.stderr).toContain(
      "fixtures_failed: 1 of 2 cases failed: swap",
    );
  });

  it("does not upload a bundle after fixture failures and preserves test filters", async () => {
    write(
      "canned.json",
      JSON.stringify({
        build: {
          error: {
            code: "fixtures_failed",
            phase: "check",
            message: "swap failed",
          },
        },
      }),
    );
    const result = await cli(
      "build",
      "publish",
      "--root",
      root,
      "--package",
      "price",
      "--json",
    );
    expect(result.code).toBe(1);
    expect(lines(result.stdout)[0].failed[0]).toMatchObject({
      phase: "check",
      message: "fixtures_failed: swap failed",
    });
    expect(sent).toHaveLength(0);
    await cli(
      "build",
      "test",
      "--root",
      root,
      "--case",
      "swap",
      "--case",
      "quote",
    );
    expect(log().at(-1)).toEqual([
      "build",
      "--dir",
      join(root, "packages/price"),
      "--test-only",
      "--case",
      "swap",
      "--case",
      "quote",
    ]);
  });

  it("a pack that fails its check leaves the last checked bundle in place (RV-WIDGET3 B1)", async () => {
    const out = join(root, "dist");
    const tar = join(out, "price.tar");
    const pack = () =>
      cli("build", "pack", "--root", root, "--no-build", "--out", out);
    expect((await pack()).code).toBe(0);
    const checked = readFileSync(tar, "utf8");

    write(
      "canned.json",
      JSON.stringify({
        build: {
          error: { code: "bundle_invalid", message: "descriptor mismatch" },
        },
      }),
    );
    const failed = await pack();
    expect(failed.code).toBe(1);
    expect(failed.stderr).toContain("descriptor mismatch");
    expect(readFileSync(tar, "utf8")).toBe(checked);
    expect(readdirSync(out)).toEqual(["price.tar"]);
  });

  it("leaves YAML to the core: an i64 literal packs, a malformed manifest gets the core's refusal", async () => {
    write(
      "packages/price/aomi.yaml",
      "package: { name: price }\ncontracts: { big: { max: 9007199254740993 } }\n",
    );
    write("canned.json", JSON.stringify({ check: {} }));
    const packed = await cli(
      "build",
      "pack",
      "--root",
      root,
      "--no-build",
      "--out",
      join(root, "dist"),
    );
    expect(packed.stderr).toBe("");
    expect(packed.code).toBe(0);

    write("packages/price/aomi.yaml", "package: [");
    const refusal = {
      error: { code: "manifest_invalid", message: "aomi.yaml: expected ]" },
    };
    write("canned.json", JSON.stringify({ check: refusal }));
    const checked = await cli(
      "build",
      "check",
      join(root, "packages/price"),
      "--json",
    );
    expect(checked.code).toBe(1);
    expect(lines(checked.stdout)).toEqual([refusal]);
  });

  it("requires a component when skipping a Rust package build", async () => {
    write("packages/price/src/lib.rs", "");
    const built = await cli("build", "test", "--root", root, "--no-build");
    expect(built.code).toBe(1);
    expect(built.stderr).toBe(
      "error: price: --no-build needs --wasm price=<path>\n",
    );
  });

  it("reports descriptor generation errors from the build pipeline", async () => {
    write("packages/price/src/lib.rs", "");
    write("packages/price/generated/descriptor.json", "{}");
    write(
      "canned.json",
      JSON.stringify({
        build: {
          error: { code: "contracts_missing", message: "no contracts" },
        },
      }),
    );
    const { code, stderr } = await cli("build", "test", "--root", root);
    expect(code).toBe(1);
    expect(stderr).toContain("price: contracts_missing: no contracts");
    expect(log().map((call) => call[0])).toEqual(["manifest", "build"]);
  });

  it.each(["pack", "test"])(
    "%s delegates contracts generation to the same build pipeline",
    async (command) => {
      write("packages/price/src/lib.rs", "");
      write(
        "packages/price/aomi.yaml",
        "package: { name: price }\ncontracts: { price-feed: { abi: missing.json } }\n",
      );
      write(
        "canned.json",
        JSON.stringify({
          manifest: {
            publisher: "alice",
            packages: [
              { path: "packages/price", package: "price", contracts: true },
            ],
            agents: [],
          },
          build: { error: { code: "io", message: "missing.json" } },
        }),
      );
      const result = await cli("build", command, "--root", root);
      expect(result.code).toBe(1);
      expect(result.stderr).toContain("price: io: missing.json");
      expect(log().map((call) => call[0])).toEqual(["manifest", "build"]);
    },
  );

  it("doctor prints each finding and fails on an error", async () => {
    const report = (level: string) => ({
      ok: level !== "error",
      findings: [{ level, subject: "packages/price", message: "a finding" }],
    });
    write("canned.json", JSON.stringify({ doctor: report("warn") }));
    const fine = await cli("build", "doctor", "--root", root);
    expect(fine.code).toBe(0);
    expect(fine.stdout).toBe("warn  packages/price  a finding\n");
    write("canned.json", JSON.stringify({ doctor: report("error") }));
    const failed = await cli("build", "doctor", "--root", root);
    expect(failed.code).toBe(1);
    expect(failed.stderr).toBe("error: doctor found errors\n");
  });

  it("resolves package manifest names independent of directory names and checks repeated selections", async () => {
    const first = join(root, "members/first");
    const second = join(root, "members/second");
    write(
      "canned.json",
      JSON.stringify({
        manifest: {
          publisher: "alice",
          packages: [
            { path: "members/first", package: "rates" },
            { path: "members/second", package: "prices" },
          ],
          agents: [],
        },
        doctor: { ok: true, findings: [] },
      }),
    );
    expect(
      (await cli("build", "gen", "--root", root, "--package", "prices")).code,
    ).toBe(0);
    expect(
      (
        await cli(
          "build",
          "doctor",
          "--root",
          root,
          "--package",
          "rates",
          "--package",
          "prices",
        )
      ).code,
    ).toBe(0);
    expect(log()).toEqual([
      ["manifest", root],
      ["gen", second],
      ["manifest", root],
      ["doctor", first],
      ["doctor", second],
    ]);
    expect(
      (await cli("build", "gen", "--root", root, "--package", "second")).code,
    ).toBe(2);
    expect((await cli("build", "doctor", root)).code).toBe(2);
  });

  it("record writes one live call as a case", async () => {
    const file = join(root, "packages/price/fixtures/live.json");
    write(
      "canned.json",
      JSON.stringify({
        record: {
          case: "live",
          file,
          expect: { data: 1 },
          exchanges: 2,
          chain_reads: 1,
        },
      }),
    );
    const recorded = await cli(
      "build",
      "record",
      "live",
      "--root",
      root,
      "--package",
      "price",
      "--tool",
      "price",
      "--rpc",
      "base=http://node",
      "--secret",
      "API_KEY=MY_KEY",
      "--evm-wallet",
      "0xabc",
    );
    expect(recorded.stdout).toBe(
      `${file}\nHTTP replies: 2, chain reads: 1. Read the file before you commit it.\n`,
    );
    expect(log().at(-1)).toEqual([
      ...["record", join(root, "packages/price"), "live", "--tool", "price"],
      ...["--evm-wallet", "0xabc", "--rpc", "base=http://node"],
      ...["--secret", "API_KEY=MY_KEY"],
    ]);
  });

  it("init, new, tool add and gen hand the folder to aomi-build-core and print its refusal", async () => {
    write(
      "canned.json",
      JSON.stringify({
        init: {
          root: "r/aomi.yaml",
          package: { package: "kit", path: "packages/kit" },
        },
        new: { package: "quotes", path: "packages/quotes" },
        tool: {
          error: {
            code: "tool_exists",
            message: "src/lib.rs already has a tool named price",
          },
        },
        gen: { error: { code: "contracts_missing", message: "nothing to do" } },
      }),
    );
    const made = await cli(
      "build",
      "init",
      join(root, "kit"),
      "--publisher",
      "alice",
    );
    expect(made.stdout).toBe("r/aomi.yaml  kit  packages/kit\n");
    const added = await cli(
      "build",
      "new",
      "package",
      "quotes",
      "--root",
      root,
    );
    expect(added.code).toBe(0);
    const tool = await cli(
      "build",
      "tool",
      "add",
      "price",
      "--root",
      root,
      "--package",
      "price",
    );
    expect(tool.code).toBe(1);
    expect(tool.stderr).toBe(
      "error: tool_exists: src/lib.rs already has a tool named price\n",
    );
    expect(
      (await cli("build", "gen", "--root", root, "--package", "price")).code,
    ).toBe(1);
    expect(log()).toEqual([
      ["init", join(root, "kit"), "--publisher", "alice"],
      ["new", "package", "quotes", "--root", root],
      ["manifest", root],
      ["tool", "add", "price", "--package", join(root, "packages/price")],
      ["manifest", root],
      ["gen", join(root, "packages/price")],
    ]);
  });
});

describe("aomi build rollback", () => {
  it("rollback_requires_target: names no default and sends nothing", async () => {
    const { code, stderr } = await cli("build", "rollback", "package", "price");
    expect(code).not.toBe(0);
    expect(stderr).not.toBe("");
    expect(sent).toHaveLength(0);
  });

  it("promotes the named release and sends the live it read", async () => {
    answers["GET /api/build/packages/price/releases"] = Response.json({
      package: "alice/price",
      live: 4,
      releases: [release(5), release(4), release(2), release(1)],
    });
    answers["POST /api/build/packages/price/promote"] = Response.json({
      package: "alice/price",
      live: 2,
    });
    const { code, stdout } = await cli(
      "build",
      "rollback",
      "package",
      "price",
      "2",
    );
    expect(code).toBe(0);
    expect(JSON.parse(new TextDecoder().decode(sent[1]!.body))).toEqual({
      release: 2,
      expected_live: 4,
    });
    expect(stdout).toContain("package alice/price  live 2 (was 4)");
  });

  it("promotes a package line by version, preserving a null live pointer", async () => {
    const row = release(3);
    answers["GET /api/build/packages/price/releases"] = Response.json({
      package: "alice/price",
      live: null,
      releases: [row],
    });
    answers["POST /api/build/packages/price/promote"] = Response.json({
      package: "alice/price",
      live: null,
      line: 3,
      version: row.version,
    });
    const args = ["build", "promote", "price", row.version, "--keep-live"];
    const result = await cli(...args);
    expect(result.stdout).toBe(
      `package alice/price 1.4.0  promoted release 3 · live -\n${builtLine}\n`,
    );
    expect(JSON.parse(new TextDecoder().decode(sent[1]!.body))).toEqual({
      version: row.version,
      keep_live: true,
      expected_live: null,
    });
    expect(lines((await cli(...args, "--json")).stdout)).toEqual([
      {
        id: "alice/price",
        version: row.version,
        live: null,
        line: 3,
        engine: row.engine,
        built_with: builtWith,
      },
    ]);
  });

  it("never sends a numeric keep-live promote to a host without version metadata", async () => {
    answers["GET /api/build/packages/price/releases"] = Response.json({
      package: "alice/price",
      live: 4,
      releases: [{ ...release(3), version: undefined }],
    });
    const result = await cli("build", "promote", "price", "3", "--keep-live");
    expect(result.code).toBe(2);
    expect(result.stderr).toContain(
      "--keep-live requires a versioned package release",
    );
    expect(sent.map((request) => request.method)).toEqual(["GET"]);
  });

  it("lists versioned, text-only and legacy releases", async () => {
    const rows = [
      release(3),
      {
        ...release(2),
        built_with: { ...builtWith, interfaces: [], sdk: null },
      },
      { ...release(1), version: undefined, built_with: undefined },
    ];
    answers["GET /api/build/packages/price/releases"] = Response.json({
      package: "alice/price",
      live: 3,
      releases: rows,
    });
    const args = ["build", "releases", "package", "price"];
    const { stdout } = await cli(...args);
    expect(stdout).toContain(`1.4.0 · ${builtLine}`);
    expect(stdout).toContain(
      "1.3.0 · built with build-core 8.0.0 · text-only · needs engine ^2.0",
    );
    expect(stdout).toContain("0.0.1 · published before versioning");
    expect(lines((await cli(...args, "--json")).stdout)[0].releases).toEqual(
      rows,
    );
  });

  it("lists a migrated agent config, which has no digest, as migrated", async () => {
    answers["GET /api/build/agents/hoodit/releases"] = Response.json({
      agent: "alice/hoodit",
      live: 1,
      releases: [
        { number: 1, digest: null, created_at: "2026-11-11T14:02:00Z" },
      ],
    });
    const { code, stdout } = await cli("build", "releases", "agent", "hoodit");
    expect(code).toBe(0);
    expect(stdout).toBe("   1  migrated  2026-11-11T14:02:00Z  selected\n");
  });

  it("names the moved pointer when the live release changed", async () => {
    answers["GET /api/build/agents/hoodit/releases"] = Response.json({
      agent: "alice/hoodit",
      live: 2,
      releases: [{ number: 2 }, { number: 1 }],
    });
    answers["POST /api/build/agents/hoodit/promote"] = Response.json(
      { code: "live_changed", message: "live is 3", live: 3 },
      { status: 409 },
    );
    const { code, stderr } = await cli(
      "build",
      "rollback",
      "agent",
      "hoodit",
      "1",
    );
    expect(code).toBe(1);
    expect(JSON.parse(new TextDecoder().decode(sent[1]!.body))).toEqual({
      config: 1,
      expected_live: 2,
    });
    expect(stderr).toBe("error: live_changed: live is 3\n");
  });
});

describe("aomi build codes", () => {
  it("creates a code, prints it once, lists and revokes", async () => {
    answers["POST /api/build/packages/price/codes"] = Response.json(
      {
        id: 7,
        package: "alice/price",
        code: "1f3a9c2e-00000000-11111111-22222222",
        agent: null,
        created_at: "2026-11-20T00:00:00Z",
      },
      { status: 201 },
    );
    answers["GET /api/build/packages/price/codes"] = Response.json({
      package: "alice/price",
      codes: [
        {
          id: 7,
          agent: null,
          created_at: "2026-11-20T00:00:00Z",
          revoked_at: null,
          grants: [
            {
              id: 8,
              account: "a",
              agent: null,
              created_at: "x",
              revoked_at: null,
            },
            {
              id: 9,
              account: "b",
              agent: null,
              created_at: "x",
              revoked_at: "y",
            },
          ],
        },
      ],
    });
    answers["DELETE /api/build/packages/price/codes/7"] = Response.json({
      package: "alice/price",
      code: 7,
      revoked: 2,
    });

    const created = await cli("build", "codes", "create", "price");
    expect(created.code).toBe(0);
    expect(created.stdout.split("\n")[0]).toBe(
      "1f3a9c2e-00000000-11111111-22222222",
    );
    expect(created.stdout).toContain("for people with the code");
    const listed = await cli("build", "codes", "list", "price");
    expect(listed.stdout).toBe(
      "   7  2026-11-20T00:00:00Z  people  1 holding  active\n",
    );
    expect(listed.stdout).not.toContain("1f3a9c2e");
    const revoked = await cli("build", "codes", "revoke", "price", "7");
    expect(revoked.stdout).toBe("code 7 revoked\n");
    expect(sent.map(({ method, path }) => `${method} ${path}`)).toEqual([
      `POST ${BUILD}/api/build/packages/price/codes`,
      `GET ${BUILD}/api/build/packages/price/codes`,
      `DELETE ${BUILD}/api/build/packages/price/codes/7`,
    ]);
    expect(JSON.parse(new TextDecoder().decode(sent[0]!.body))).toEqual({});
  });

  it("sends the agent a code is for", async () => {
    answers["POST /api/build/packages/price/codes"] = Response.json(
      {
        id: 3,
        package: "alice/price",
        code: "c",
        agent: "alice/hoodit",
        created_at: "now",
      },
      { status: 201 },
    );
    const { code, stdout } = await cli(
      "build",
      "codes",
      "create",
      "price",
      "--agent",
      "alice/hoodit",
    );
    expect(code).toBe(0);
    expect(stdout).toContain("for alice/hoodit");
    expect(JSON.parse(new TextDecoder().decode(sent[0]!.body))).toEqual({
      agent: "alice/hoodit",
    });
  });
});

describe.runIf(BUILT_CORE)("aomi-build-core", () => {
  beforeEach(() => {
    process.env.AOMI_BUILD_CORE = BUILT_CORE;
  });

  it("migrates a copy of a 1.x project, then publishes its YAML package and agent", async () => {
    const source = join(root, "legacy");
    const target = join(root, "converted");
    write(
      "legacy/aomi.toml",
      `[project]
publisher = "alice"
[[packages]]
path = "packages/price"
[[agents]]
name = "desk"
display_name = "Desk"
voice = "agents/desk.md"
packages = ["alice/price"]
model_cost = "builder"
audience = "public"
`,
    );
    write("legacy/agents/desk.md", "Answer briefly.");
    write(
      "legacy/packages/price/aomi.toml",
      `[package]
name = "price"
display_name = "Prices"
description = "Look up prices"
version = "1.4.0"
engine = "^1.0"
skills = [{ id = "quote", path = "skills/quote.md", description = "Quotes" }]
`,
    );
    write("legacy/packages/price/skills/quote.md", "Quote a token.");
    const before = await cli("build", "publish", "--root", source);
    expect(before.stderr).toContain("aomi build migrate");
    expect(sent).toHaveLength(0);
    const migrated = await cli("build", "migrate", source, "--out", target);
    expect(migrated.code, migrated.stderr).toBe(0);
    expect(existsSync(join(source, "aomi.toml"))).toBe(true);
    expect(existsSync(join(source, "aomi.yaml"))).toBe(false);
    const folders = await cli("build", "manifest", "--root", target);
    expect(folders.stdout).toBe("packages/price\n");
    const manifest = await cli("build", "manifest", "--root", target, "--json");
    expect(lines(manifest.stdout)).toMatchObject([
      {
        publisher: "alice",
        packages: [
          { package: "price", path: "packages/price", contracts: false },
        ],
        agents: [{ name: "desk" }],
      },
    ]);
    const single = await cli(
      "build",
      "publish",
      "--root",
      join(target, "packages/price"),
    );
    expect(single.stderr).toContain("project folder");
    expect(sent).toHaveLength(0);

    answers["POST /api/build/packages/alice%2Fprice/releases"] = Response.json({
      package: "alice/price",
      release: release(1),
      live: null,
    });
    answers["POST /api/build/agents/alice%2Fdesk/releases"] = Response.json({
      agent: "alice/desk",
      release: release(1),
      live: null,
    });
    const published = await cli("build", "publish", "--root", target);
    expect(published.code, published.stderr).toBe(0);
    expect(sent).toHaveLength(2);
    expect(untar(sent[0]!.body)["aomi.yaml"]!.toString()).toContain("^2.0");
    expect(JSON.parse(new TextDecoder().decode(sent[1]!.body))).toEqual({
      root: readFileSync(join(target, "aomi.yaml"), "utf8"),
      files: { "agents/desk.md": "Answer briefly." },
    });
  });

  it("runs the authoring loop: init, new agent, contracts add, gen, doctor, test, pack", async () => {
    const project = join(root, "kit");
    const package_ = join(project, "packages/kit");
    const usdc = "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48";
    write(
      "usdc.json",
      JSON.stringify([
        {
          type: "function",
          name: "approve",
          inputs: [
            { name: "spender", type: "address" },
            { name: "amount", type: "uint256" },
          ],
          outputs: [{ name: "", type: "bool" }],
          stateMutability: "nonpayable",
        },
      ]),
    );
    const steps = [
      ["init", project, "--publisher", "alice"],
      ["new", "agent", "desk", "--root", project],
      [
        "contracts",
        "add",
        "usdc",
        "--file",
        join(root, "usdc.json"),
        "--address",
        `ethereum=${usdc}`,
        "--root",
        project,
        "--package",
        "kit",
      ],
      ["gen", "--root", project, "--package", "kit"],
      ["doctor", "--root", project],
      ["test", "--root", project],
      ["pack", "--root", project, "--out", join(root, "dist")],
    ];
    for (const step of steps) {
      const autoGenerate = step[0] === "test" || step[0] === "pack";
      if (autoGenerate)
        rmSync(join(package_, "generated"), { recursive: true, force: true });
      const { code, stderr } = await cli("build", ...step);
      expect(stderr, step.join(" ")).toBe("");
      expect(code, step.join(" ")).toBe(0);
      if (autoGenerate) {
        expect(existsSync(join(package_, "generated/descriptor.json"))).toBe(
          true,
        );
        expect(existsSync(join(package_, "generated/contracts.ts"))).toBe(true);
      }
    }
    const yaml = readFileSync(join(package_, "aomi.yaml"), "utf8");
    expect(yaml).toContain(
      "yaml-language-server: $schema=../../aomi.schema.json",
    );
    expect(yaml).toContain("  version: 0.1.0");
    expect(yaml).toContain("  engine: ^2.0");
    expect(
      (await cli("build", "new", "package", "extra", "--root", project)).code,
    ).toBe(0);
    const extra = readFileSync(
      join(project, "packages/extra/aomi.yaml"),
      "utf8",
    );
    expect(extra).toContain("  version: 0.1.0");
    expect(extra).toContain("  engine: ^2.0");
    expect(yaml).toContain("contracts:\n  usdc:");
    expect(existsSync(join(package_, "generated/descriptor.json"))).toBe(true);
    const bundle = untar(readFileSync(join(root, "dist/kit.tar")));
    expect(Object.keys(bundle)).toContain("abi/usdc.json");

    const again = await cli("build", "init", project, "--publisher", "alice");
    expect(again.code).toBe(1);
    expect(again.stderr).toMatch(/^error: project_exists: /);
  });

  it(
    "runs selected fixtures on the component and preserves the core's JSON on exit 0 and 1",
    { timeout: 60_000 },
    async () => {
      write(
        "aomi.yaml",
        "project: { publisher: alice }\npackages: [members/reader, members/notes]\n",
      );
      write(
        "members/notes/aomi.yaml",
        "package: { name: notes, display_name: Notes, description: Notes, version: 1.4.0, engine: ^2.0 }\n",
      );
      cpSync(
        join(SDK, "sdk/examples/hello-reader"),
        join(root, "members/reader"),
        { recursive: true },
      );
      const wasm = join(SDK, "sandbox/tests/fixtures/hello_reader.wasm");
      const args = [
        "build",
        "test",
        "--root",
        root,
        "--no-build",
        "--wasm",
        `hello-reader=${wasm}`,
        "--json",
      ];
      const selection = [
        "--package",
        "hello-reader",
        "--case",
        "price",
        "--case",
        "no-coins",
      ];
      const passed = await cli(...args, ...selection);
      expect(passed.code, passed.stderr).toBe(0);
      const reports = lines(passed.stdout);
      expect(reports).toHaveLength(1);
      const [report] = reports;
      expect(report).toMatchObject({
        package: "hello-reader",
        digest: expect.stringMatching(/^[a-f0-9]{64}$/),
        passed: 2,
        failed: 0,
        cases: [
          { case: "no-coins", result: "pass" },
          { case: "price", result: "pass" },
        ],
        host_checks: { publish: expect.any(Array), stage: expect.any(Array) },
      });

      write(
        "members/reader/fixtures/no-coins.json",
        JSON.stringify({
          tool: "price",
          args: { coins: [] },
          expect: { error: "other" },
        }),
      );
      const failed = await cli(...args);
      expect(failed.code).toBe(1);
      expect(lines(failed.stdout)).toMatchObject([
        {
          package: "hello-reader",
          passed: 2,
          failed: 1,
          cases: [
            {
              case: "no-coins",
              result: "fail",
              message: expect.stringContaining("other"),
            },
            { case: "price", result: "pass" },
            { case: "upstream-500", result: "pass" },
          ],
          error: { code: "fixtures_failed" },
          host_checks: report.host_checks,
        },
        { package: "notes", passed: 0, failed: 0, cases: [] },
      ]);

      const unknown = await cli(
        ...args,
        "--package",
        "hello-reader",
        "--case",
        "missing",
      );
      expect(unknown.code).toBe(1);
      expect(lines(unknown.stdout)).toEqual([
        {
          error: {
            code: "fixture_invalid",
            message: expect.stringContaining("missing"),
          },
        },
      ]);
    },
  );

  it.runIf(existsSync(OFFICIAL))(
    "publish refuses what aomi-build-core rejects, before any upload",
    async () => {
      write("aomi.yaml", "project: { publisher: aomi }\npackages: [aave]\n");
      cpSync(join(OFFICIAL, "aave"), join(root, "aave"), { recursive: true });
      write("aave.wasm", "\0asm");
      const { code, stderr } = await cli(
        "build",
        "publish",
        "--root",
        root,
        "--no-build",
        "--wasm",
        `aave=${join(root, "aave.wasm")}`,
      );
      expect(code).toBe(1);
      expect(stderr).toMatch(/^error: aave: not_a_component: /);
      expect(sent).toHaveLength(0);
    },
  );
});

describe("builder identity and secret slots", () => {
  const identity = {
    publisher: "alice",
    capabilities: ["package:publish", "package:secrets"],
    packages: [
      {
        id: "alice/price",
        live_release: 3,
        verified: false,
        listed: true,
        active: true,
      },
    ],
    agents: [{ id: "alice/main", live_release: null, status: "active" }],
  };
  const path = "/api/build/packages/price/secrets/TOKEN";
  beforeEach(() => {
    answers["GET /api/build/publishers/me"] = Response.json(identity);
  });
  const input = (value: string) =>
    vi
      .spyOn(process, "stdin", "get")
      .mockReturnValue(
        Readable.from([Buffer.from(value)]) as typeof process.stdin,
      );

  it("reports the publisher, key scopes and live releases", async () => {
    expect((await cli("build", "whoami")).stdout).toBe(
      "publisher  alice\nkey        package:publish package:secrets\npackages   alice/price (live 3)\nagents     alice/main (no live release)\n",
    );
    expect(lines((await cli("build", "whoami", "--json")).stdout)).toEqual([
      identity,
    ]);
    answers["GET /api/build/publishers/me"] = Response.json({
      ...identity,
      capabilities: undefined,
      agents: [{ id: "alice/main", status: "active", live_config: 3 }],
    });
    expect(lines((await cli("build", "whoami", "--json")).stdout)).toEqual([
      { ...identity, capabilities: [] },
    ]);
    delete process.env.AOMI_BUILDER_KEY;
    expect(await cli("build", "whoami")).toMatchObject({
      code: 2,
      stderr: "error: Set AOMI_BUILDER_KEY or pass --key-file\n",
    });
  });

  it("release commands never print a malformed builder key", async () => {
    const secret = "aomi_key_SECRET_9f3a";
    process.env.AOMI_BUILDER_KEY = `${secret}\nsecond line`;
    const result = await cli("build", "whoami");
    expect(result.code).toBe(2);
    expect(result.stdout + result.stderr).not.toContain(secret);
    expect(result.stderr).toContain("The builder key is malformed");
    expect(sent).toHaveLength(0);
  });

  it("includes the live version in whoami", async () => {
    const pkg = { ...identity.packages[0], live_version: "1.4.0" };
    answers["GET /api/build/publishers/me"] = Response.json({
      ...identity,
      packages: [pkg],
    });
    expect((await cli("build", "whoami")).stdout).toContain(
      "packages   alice/price (live 3, 1.4.0)\n",
    );
    expect(
      lines((await cli("build", "whoami", "--json")).stdout)[0].packages,
    ).toEqual([pkg]);
  });

  it("sets a builder secret from stdin, preserving whitespace and stripping one newline", async () => {
    answers["PUT " + path] = Response.json({ slot: "TOKEN", status: "set" });
    for (const json of [false, true]) {
      input(" private\nvalue\n\r\n");
      const result = await cli(
        "build",
        "secret",
        "set",
        "price",
        "TOKEN",
        ...(json ? ["--json"] : []),
      );
      expect(result.code).toBe(0);
      expect(result.stderr).toBe("");
      expect(result.stdout).not.toContain("private");
      if (json)
        expect(lines(result.stdout)).toEqual([
          { package: "alice/price", slot: "TOKEN", status: "set" },
        ]);
      else expect(result.stdout).toBe("alice/price TOKEN: set\n");
      expect(sent.at(-1)).toMatchObject({
        method: "PUT",
        path: BUILD + path,
        auth: "Bearer " + KEY,
        redirect: "error",
      });
      expect(JSON.parse(new TextDecoder().decode(sent.at(-1)!.body))).toEqual({
        value: " private\nvalue\n",
      });
    }
  });

  it("rejects empty input and an extra positional value before sending", async () => {
    input("\n");
    expect(await cli("build", "secret", "set", "price", "TOKEN")).toMatchObject(
      { code: 2, stderr: "error: empty value\n" },
    );
    const unexpected = await cli(
      "build",
      "secret",
      "set",
      "price",
      "TOKEN",
      "unwanted-private-value",
    );
    expect(unexpected.code).toBe(2);
    expect(unexpected.stdout + unexpected.stderr).not.toContain(
      "unwanted-private-value",
    );
    expect(sent).toEqual([]);
  });

  it("clears a qualified slot and reports the manager refusal", async () => {
    const route = "/api/build/packages/alice%2Fprice/secrets/TOKEN";
    answers["DELETE " + route] = Response.json({
      slot: "TOKEN",
      status: "missing",
    });
    const command = ["build", "secret", "clear", "alice/price", "TOKEN"];
    expect((await cli(...command)).stdout).toBe("alice/price TOKEN: cleared\n");
    expect(lines((await cli(...command, "--json")).stdout)).toEqual([
      { package: "alice/price", slot: "TOKEN", status: "missing" },
    ]);
    expect(sent[0]).toMatchObject({
      method: "DELETE",
      path: BUILD + route,
      body: new Uint8Array(),
    });
    answers["DELETE " + route] = Response.json(
      { code: "insufficient_scope", message: "package:secrets required" },
      { status: 403 },
    );
    expect(await cli(...command)).toMatchObject({
      code: 1,
      stderr: "error: insufficient_scope: package:secrets required\n",
    });
  });

  it("lists slot metadata as rows or JSON lines and handles an empty release", async () => {
    const slots = [
      {
        name: "TOKEN",
        owner: "builder",
        required: true,
        status: "set",
        description: "",
      },
      {
        name: "KEY",
        owner: "person",
        required: false,
        status: "users_add_their_own",
        description: "",
      },
    ];
    const route = "GET /api/build/packages/price";
    const command = ["build", "secret", "list", "price"];
    answers[route] = Response.json({ slots });
    expect(lines((await cli(...command, "--json")).stdout)).toEqual(slots);
    const { stdout } = await cli(...command);
    expect(stdout).toMatch(/NAME\s+OWNER\s+REQUIRED\s+STATUS/);
    expect(stdout).toMatch(/KEY\s+person\s+no\s+each person adds their own/);
    answers[route] = Response.json({ slots: [] });
    expect((await cli(...command)).stdout).toBe(
      "No secret slots in the live release\n",
    );
    expect((await cli(...command, "--json")).stdout).toBe("");
  });
});
