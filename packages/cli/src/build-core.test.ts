// @vitest-environment node
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { core } from "./build-core";

const real = { platform: process.platform, arch: process.arch };
const runOn = (platform: string, arch: string) => {
  Object.defineProperty(process, "platform", { value: platform });
  Object.defineProperty(process, "arch", { value: arch });
};
const saved = process.env.AOMI_BUILD_CORE;

afterEach(() => {
  runOn(real.platform, real.arch);
  if (saved === undefined) delete process.env.AOMI_BUILD_CORE;
  else process.env.AOMI_BUILD_CORE = saved;
});

it.each([
  ["win32", "x64"],
  ["linux", "arm64"],
  ["darwin", "x64"],
])("names the shipped platforms on %s-%s", (platform, arch) => {
  delete process.env.AOMI_BUILD_CORE;
  runOn(platform, arch);
  expect(() => core(["manifest"])).toThrow(
    `aomi build runs on linux-x64 and darwin-arm64, not ${platform}-${arch}: set AOMI_BUILD_CORE`,
  );
});

it("asks for a newer core when an old one cannot read a versioned manifest", () => {
  const old = join(mkdtempSync(join(tmpdir(), "core-")), "aomi-build-core");
  writeFileSync(
    old,
    `#!/bin/sh\necho '{"findings":[{"level":"error","message":"[manifest_invalid] aomi.toml: missing field \`world\`"}],"ok":false}'\nexit 1\n`,
  );
  chmodSync(old, 0o755);
  process.env.AOMI_BUILD_CORE = old;
  expect(() => core(["doctor", "."])).toThrow(
    "This manifest needs aomi-build-core 2.0.2 or later (package versions and engine): AOMI_BUILD_CORE points at an older one",
  );
});
