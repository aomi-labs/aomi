import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const root = process.cwd();
const publicPackages = [
  "client",
  "react",
  "service-identity",
  "account",
  "deploy",
  "cli",
  "widget",
];
// The CLI's platform binaries, published by the tag flow before the CLI.
const buildCorePackages = ["build-core-linux-x64", "build-core-darwin-arm64"];
const tagOrder = [
  "client",
  "react",
  "service-identity",
  "account",
  "deploy",
  ...buildCorePackages,
  "cli",
  "widget",
];
const repository = {
  type: "git",
  url: "git+https://github.com/aomi-labs/aomi.git",
};
const realGit = execFileSync("which", ["git"], { encoding: "utf8" }).trim();
let directory;
let candidate;
let environment;
const git = (...args) =>
  execFileSync(realGit, args, {
    cwd: directory,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
const verify = (env = {}) =>
  spawnSync("bash", [resolve(root, ".github/scripts/verify-main-ci.sh")], {
    cwd: directory,
    encoding: "utf8",
    env: { ...environment, ...env },
  });
const publish = (env = {}) =>
  spawnSync(
    process.execPath,
    [resolve(root, "scripts/publish-tagged-packages.mjs")],
    {
      cwd: directory,
      encoding: "utf8",
      env: {
        ...environment,
        GITHUB_SHA: candidate,
        GITHUB_REF_NAME: "packages-v3.1.0",
        ...env,
      },
    },
  );
const tokenWorkflow = readFileSync(
  resolve(root, ".github/workflows/publish-npm-token.yml"),
  "utf8",
);
const tokenPublishScript = tokenWorkflow
  .split("      - name: Publish versions not already present\n")[1]
  .split("        run: |\n")[1]
  .split("\n")
  .map((line) => line.replace(/^          /, ""))
  .join("\n");
const publishWithToken = () =>
  spawnSync("bash", ["-euo", "pipefail", "-c", tokenPublishScript], {
    cwd: directory,
    encoding: "utf8",
    env: { ...environment, RUNNER_TEMP: directory },
  });
function commitFile(path, content) {
  mkdirSync(resolve(directory, path, ".."), { recursive: true });
  writeFileSync(join(directory, path), content);
  git("add", path);
  git("commit", "-qm", `Change ${path}`);
  git("update-ref", "refs/remotes/origin/main", "HEAD");
}

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "aomi-publish-policy-"));
  git("init", "-q");
  git("config", "user.email", "policy@example.test");
  git("config", "user.name", "Publication policy fixture");
  for (const name of publicPackages) {
    mkdirSync(join(directory, "packages", name), { recursive: true });
    writeFileSync(
      join(directory, "packages", name, "package.json"),
      JSON.stringify({
        name: `@aomi-labs/${name}`,
        version: "1.0.0",
        repository,
      }),
    );
  }
  for (const name of buildCorePackages) {
    mkdirSync(join(directory, "packages", name, "bin"), { recursive: true });
    writeFileSync(
      join(directory, "packages", name, "package.json"),
      JSON.stringify({
        name: `@aomi-labs/${name}`,
        version: "1.0.0",
        repository,
        files: ["bin/aomi-build-core"],
      }),
    );
  }
  git("add", ".");
  git("commit", "-qm", "Frozen candidate");
  // The workflow builds each binary into its untracked bin/ before publishing.
  for (const name of buildCorePackages)
    writeFileSync(
      join(directory, "packages", name, "bin/aomi-build-core"),
      "binary",
    );
  candidate = git("rev-parse", "HEAD");
  git("update-ref", "refs/remotes/origin/main", candidate);
  git("tag", "packages-v3.1.0", candidate);
  const bin = join(directory, "test-bin");
  mkdirSync(bin);
  writeFileSync(
    join(bin, "git"),
    '#!/bin/sh\nif [ "$1" = fetch ]; then exit 0; fi\nif [ "$1" = show ] && [ "$2" = origin/main:scripts/check-published-cli.mjs ]; then cat scripts/check-published-cli.mjs; exit; fi\nexec "$REAL_GIT" "$@"\n',
  );
  writeFileSync(
    join(bin, "gh"),
    '#!/bin/sh\nprintf "%s\\n" "$@" >> "$GH_CALL_LOG"\ncase "$*" in\n  */jobs\\?*) printf "%s\\n" "${GH_MOCK_WIDGET_JOB_ID-456}" ;;\n  *) printf "%s\\n" "${GH_MOCK_RUN_ID-123}" ;;\nesac\n',
  );
  for (const name of ["git", "gh"]) chmodSync(join(bin, name), 0o755);
  mkdirSync(join(directory, "scripts"));
  writeFileSync(
    join(directory, "scripts/publish-package-if-needed.mjs"),
    `import { appendFileSync } from "node:fs";
    if (process.env.EXPECT_DIST_TAG && process.env.NPM_DIST_TAG !== process.env.EXPECT_DIST_TAG)
      throw new Error("Wrong npm tag for " + process.argv[2]);
    appendFileSync(process.env.PUBLISH_LOG, process.argv[2] + "\\n");`,
  );
  writeFileSync(
    join(directory, "scripts/check-published-cli.mjs"),
    'import{appendFileSync}from"node:fs";if(process.env.CLI_INSTALL_FAIL)throw new Error("replacement CLI install failed");appendFileSync(process.env.PUBLISH_LOG,"verified-cli-install\\n");',
  );
  environment = {
    ...process.env,
    PATH: `${bin}:${process.env.PATH}`,
    REAL_GIT: realGit,
    GH_TOKEN: "fixture",
    GITHUB_REPOSITORY: "fixture/repository",
    CANDIDATE_SHA: candidate,
    GH_CALL_LOG: join(directory, "gh.log"),
    PUBLISH_LOG: join(directory, "published.log"),
  };
});
afterEach(() => rmSync(directory, { recursive: true, force: true }));

describe("immutable package publication policy", () => {
  it("rejects superseding changes in every public package and the historical widget path", () => {
    for (const path of [
      ...[...publicPackages, ...buildCorePackages].map(
        (name) => `packages/${name}`,
      ),
      "apps/shadcn-registry",
    ]) {
      git("reset", "--hard", candidate);
      commitFile(`${path}/src/changed.ts`, "export const changed = true;\n");
      const result = verify();
      expect(result.status, path).toBe(1);
      expect(result.stderr).toContain("Refusing to publish");
      expect(
        verify({ ALLOW_PUBLISHABLE_PACKAGE_DRIFT: "true" }).status,
        path,
      ).toBe(0);
    }
  });

  it("rejects a superseded build-core source pin", () => {
    commitFile(".github/actions/build-core/action.yml", "changed");
    expect(verify().status).toBe(1);
  });

  it("accepts unrelated main changes while requiring successful CI for the exact candidate", () => {
    commitFile("docs/notes.md", "Unrelated documentation\n");
    expect(verify().status).toBe(0);
    expect(readFileSync(environment.GH_CALL_LOG, "utf8")).toContain(
      `head_sha=${candidate}`,
    );
    const missing = verify({ GH_MOCK_RUN_ID: "" });
    expect(missing.status).toBe(1);
    expect(missing.stderr).toContain("No successful CI run");
  });

  it("rejects a candidate outside reviewed main ancestry", () => {
    commitFile("docs/branch.md", "Unmerged candidate\n");
    const unmerged = git("rev-parse", "HEAD");
    git("update-ref", "refs/remotes/origin/main", candidate);
    const result = verify({ CANDIDATE_SHA: unmerged });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("only accepts a SHA merged into main");
  });

  it("publishes every tagged package to next and checks the CLI install", () => {
    const result = publish({ NPM_DIST_TAG: "latest", EXPECT_DIST_TAG: "next" });
    expect(result.status, result.stderr).toBe(0);
    expect(
      readFileSync(environment.PUBLISH_LOG, "utf8").trim().split("\n"),
    ).toEqual([
      ...tagOrder.map((name) => `packages/${name}`),
      "verified-cli-install",
    ]);
    const calls = readFileSync(environment.GH_CALL_LOG, "utf8");
    expect(calls).toContain(
      `ci.yml/runs?branch=main&event=push&head_sha=${candidate}`,
    );
    expect(calls).toContain("actions/runs/123/jobs?filter=latest");
    expect(calls).toContain('.conclusion == "success"');
  });

  it("refuses to publish a CLI binary package whose binary was not built", () => {
    rmSync(join(directory, "packages/build-core-darwin-arm64/bin"), {
      recursive: true,
    });
    const result = publish();
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain(
      "@aomi-labs/build-core-darwin-arm64 is missing bin/aomi-build-core",
    );
    // Checked before the first registry write: nothing is published.
    expect(existsSync(environment.PUBLISH_LOG)).toBe(false);
  });

  it("refuses a package whose repository npm provenance would reject", () => {
    // Account sits after Client in publish order, so a late check would
    // already have published Client.
    writeFileSync(
      join(directory, "packages/account/package.json"),
      JSON.stringify({ name: "@aomi-labs/account", version: "1.0.0" }),
    );
    git("commit", "-qam", "Drop Account repository");
    candidate = git("rev-parse", "HEAD");
    git("tag", "-f", "packages-v3.1.0", candidate);
    const result = publish();
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain(
      "@aomi-labs/account must name the aomi-labs/aomi repository",
    );
    expect(existsSync(environment.PUBLISH_LOG)).toBe(false);
  });

  it("refuses a token publication of a CLI that ships aomi-build-core", () => {
    writeFileSync(
      join(directory, "packages/cli/package.json"),
      JSON.stringify({
        name: "@aomi-labs/cli",
        version: "1.0.0",
        optionalDependencies: {
          "@aomi-labs/build-core-linux-x64": "workspace:1.0.0",
        },
      }),
    );
    const result = publishWithToken();
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("publish it with a packages-v* tag");
    expect(existsSync(environment.PUBLISH_LOG)).toBe(false);
  });

  it("publishes the Account dependency before Account in the token workflow", () => {
    const result = publishWithToken();
    expect(result.status, result.stderr).toBe(0);
    expect(
      readFileSync(environment.PUBLISH_LOG, "utf8").trim().split("\n"),
    ).toEqual([
      "packages/client",
      "packages/service-identity",
      "packages/account",
      "packages/deploy",
      "packages/cli",
      "packages/react",
      "packages/widget",
      "verified-cli-install",
    ]);
  });

  it("keeps token publication compatible with older frozen candidates", () => {
    rmSync(join(directory, "packages/service-identity"), { recursive: true });
    writeFileSync(
      join(directory, "packages/account/package.json"),
      JSON.stringify({ name: "@aomi-labs/account", private: true }),
    );
    const result = publishWithToken();
    expect(result.status, result.stderr).toBe(0);
    const published = readFileSync(environment.PUBLISH_LOG, "utf8");
    expect(published).not.toContain("packages/service-identity");
    expect(published).not.toContain("packages/account");
    expect(published).toContain("verified-cli-install");
  });

  it.each([
    ["tag", publish],
    ["token", publishWithToken],
  ])("publishes runtime workspace dependencies first via %s", (_, run) => {
    const result = run();
    expect(result.status, result.stderr).toBe(0);
    const manifests = readFileSync(environment.PUBLISH_LOG, "utf8")
      .trim()
      .split("\n")
      .filter((path) => path !== "verified-cli-install")
      .map((path) =>
        JSON.parse(readFileSync(resolve(root, path, "package.json"), "utf8")),
      );
    const published = new Set();
    for (const manifest of manifests) {
      for (const [name, version] of Object.entries(
        manifest.dependencies ?? {},
      )) {
        if (version.startsWith("workspace:")) {
          expect(published.has(name), `${manifest.name} requires ${name}`).toBe(
            true,
          );
        }
      }
      published.add(manifest.name);
    }
  });

  it("rejects missing tag contracts, mismatched checkout SHA and modified tracked content", () => {
    expect(publish({ GH_MOCK_RUN_ID: "" }).stderr).toContain(
      "same-SHA main CI",
    );
    expect(publish({ GH_MOCK_WIDGET_JOB_ID: "" }).stderr).toContain(
      "same-SHA widget package contracts",
    );
    expect(publish({ GITHUB_SHA: "0".repeat(40) }).stderr).toContain(
      "immutable tag SHA",
    );
    writeFileSync(join(directory, "packages/client/package.json"), "{}\n");
    expect(publish().stderr).toContain("modified tracked checkout");
  });

  it("fails publication when the replacement CLI cannot be installed", () => {
    const result = publish({ CLI_INSTALL_FAIL: "1" });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("replacement CLI install failed");
    expect(readFileSync(environment.PUBLISH_LOG, "utf8")).not.toContain(
      "verified-cli-install",
    );
  });
});
