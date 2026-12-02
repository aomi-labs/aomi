import { execSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { crateFileTree, packageCrate } from "./artifacts";

let roots: string[] = [];

function fixtureSdkRoot(packageName: string): string {
  const root = mkdtempSync(path.join(tmpdir(), "artifacts-test-"));
  roots.push(root);
  const packageDir = path.join(root, "packages", packageName);
  mkdirSync(path.join(packageDir, "src", "client"), { recursive: true });
  mkdirSync(path.join(packageDir, "target", "release"), { recursive: true });
  writeFileSync(path.join(packageDir, "Cargo.toml"), "[package]\n");
  writeFileSync(path.join(packageDir, ".aomi-release.json"), "{}");
  writeFileSync(path.join(packageDir, "Cargo.lock"), "# lock\n");
  writeFileSync(path.join(packageDir, "src", "lib.rs"), "// lib\n");
  writeFileSync(path.join(packageDir, "src", "tool.rs"), "// tool\n");
  writeFileSync(
    path.join(packageDir, "src", "client", "client.rs"),
    "// client\n",
  );
  writeFileSync(path.join(packageDir, "target", "release", "junk.bin"), "junk");
  return root;
}

afterEach(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
  roots = [];
});

describe("crateFileTree", () => {
  it("walks the crate, folders first, skipping target and Cargo.lock", () => {
    const root = fixtureSdkRoot("my-package");
    const tree = crateFileTree(
      path.join(root, "packages", "my-package"),
      "my-package",
    );
    expect(tree).toHaveLength(1);
    const paths = JSON.stringify(tree);
    expect(paths).toContain("my-package/src/tool.rs");
    expect(paths).toContain("my-package/src/client/client.rs");
    expect(paths).not.toContain("target");
    expect(paths).not.toContain("Cargo.lock");
    // Folders sort before files.
    expect(tree[0].children?.[0].path).toBe("my-package/src");
  });

  it("returns empty for a missing directory", () => {
    expect(crateFileTree("/nonexistent/nowhere", "x")).toEqual([]);
  });
});

describe("packageCrate", () => {
  it("embeds a decodable tarball plus the tree", async () => {
    const root = fixtureSdkRoot("my-package");
    const artifact = await packageCrate({
      sdkRoot: root,
      packageName: "my-package",
    });
    expect(artifact.warning).toBe("");
    expect(JSON.parse(artifact.fileTreeJson)).toHaveLength(1);
    const tarPath = path.join(roots[0], "roundtrip.tar.gz");
    writeFileSync(tarPath, Buffer.from(artifact.crateTarB64, "base64"));
    const listing = execSync(`tar -tzf ${JSON.stringify(tarPath)}`).toString();
    expect(listing).toContain("my-package/src/tool.rs");
    expect(listing).not.toContain("target/");
    expect(listing).not.toContain("Cargo.lock");
    expect(listing).not.toContain(".aomi-release.json");
  });

  it("degrades to tree-only with a warning when the crate is missing", async () => {
    const root = mkdtempSync(path.join(tmpdir(), "artifacts-test-"));
    roots.push(root);
    const artifact = await packageCrate({
      sdkRoot: root,
      packageName: "ghost",
    });
    expect(artifact.crateTarB64).toBe("");
    expect(artifact.warning).toContain("no generated crate");
  });
});
