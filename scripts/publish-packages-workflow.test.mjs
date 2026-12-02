import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const workflow = readFileSync(
  resolve(process.cwd(), ".github/workflows/publish-packages.yml"),
  "utf8",
);

/** The `run` script of the step named `name`, dedented. */
function step(name) {
  const lines = workflow
    .split(`      - name: ${name}\n`)[1]
    .split("        run: |\n")[1]
    .split("\n");
  const end = lines.findIndex((line) => line && !line.startsWith("          "));
  return lines
    .slice(0, end)
    .map((line) => line.slice(10))
    .join("\n");
}

let directory;
beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "publish-packages-workflow-"));
});
afterEach(() => rmSync(directory, { recursive: true, force: true }));

const run = (script, env) =>
  spawnSync("bash", ["-e", "-c", script], {
    cwd: directory,
    encoding: "utf8",
    env: { PATH: process.env.PATH, ...env },
  });

describe("publish-packages workflow", () => {
  it.each([
    "https://aomi.build",
    "https://staging.aomi.build/",
    "https://build.aomi.dev",
    "https://build-staging.aomi.dev",
  ])("accepts the Build origin %s", (BUILD_URL) => {
    expect(run(step("Check the Aomi Build URL"), { BUILD_URL }).status).toBe(0);
  });

  it("rejects a build-url without echoing it", () => {
    const result = run(step("Check the Aomi Build URL"), {
      BUILD_URL: "https://user:pa55word@evil.example/?key=t0ken",
    });
    expect(result.status).toBe(1);
    expect(result.stdout).toContain(
      "use https://aomi.build or https://staging.aomi.build for build-url",
    );
    expect(result.stdout + result.stderr).not.toMatch(/pa55word|t0ken|evil/);
  });

  it("reads the manifest with isolated Python that never sees the git token", () => {
    const bin = join(directory, "bin");
    mkdirSync(bin);
    mkdirSync(join(directory, "packages/price"), { recursive: true });
    writeFileSync(join(directory, "packages/price/Cargo.toml"), "");
    writeFileSync(
      join(directory, "aomi.toml"),
      '[[packages]]\npath = "packages/price"\n',
    );
    // A caller-local module that would shadow the standard library.
    writeFileSync(
      join(directory, "tomllib.py"),
      'open("planted", "w").write("imported")\nraise SystemExit(3)\n',
    );
    const realPython = spawnSync("which", ["python3"], {
      encoding: "utf8",
    }).stdout.trim();
    writeFileSync(
      join(bin, "python3"),
      `#!/bin/sh\nprintf '%s\\n' "\${AOMI_GIT_READ_TOKEN-unset}" >> python-env\nexec ${realPython} "$@"\n`,
    );
    writeFileSync(
      join(bin, "cargo"),
      `#!/bin/sh\nprintf '%s\\n' "$*" >> cargo-calls\n`,
    );
    chmodSync(join(bin, "python3"), 0o755);
    chmodSync(join(bin, "cargo"), 0o755);

    const result = run(step("Fetch Rust dependencies"), {
      PATH: `${bin}:${process.env.PATH}`,
      AOMI_GIT_READ_TOKEN: "gh-t0ken",
    });
    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
    expect(existsSync(join(directory, "planted"))).toBe(false);
    expect(readFileSync(join(directory, "python-env"), "utf8")).toBe("unset\n");
    expect(readFileSync(join(directory, "cargo-calls"), "utf8")).toBe(
      "fetch --manifest-path packages/price/Cargo.toml\n",
    );
  });
});
