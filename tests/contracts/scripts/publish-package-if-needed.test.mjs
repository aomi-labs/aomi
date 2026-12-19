import { readFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { EventEmitter } from "node:events";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { publishPackageIfNeeded } from "../../../scripts/publish-package-if-needed.mjs";

// Keep the default export: the module under test may be loaded through CJS interop.
vi.mock("node:child_process", async (importOriginal) => {
  const actual = await importOriginal();
  const spawn = vi.fn();
  return { ...actual, default: { ...actual, spawn }, spawn };
});
afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllEnvs();
});

const packageDirectory = path.resolve("packages/client");
const packageManifest = JSON.parse(
  readFileSync(path.join(packageDirectory, "package.json"), "utf8"),
);
const packageSpec = `${packageManifest.name}@${packageManifest.version}`;

describe("publishPackageIfNeeded", () => {
  it("skips an exact version that is already published", async () => {
    const publishImpl = vi.fn();

    await expect(
      publishPackageIfNeeded(packageDirectory, {
        fetchImpl: vi.fn(async () => new Response(null, { status: 200 })),
        publishImpl,
      }),
    ).resolves.toBe("skipped");

    expect(publishImpl).not.toHaveBeenCalled();
  });

  it("publishes when the exact version is absent", async () => {
    const publishImpl = vi.fn(async () => undefined);

    await expect(
      publishPackageIfNeeded(packageDirectory, {
        fetchImpl: vi.fn(async () => new Response(null, { status: 404 })),
        publishImpl,
      }),
    ).resolves.toBe("published");

    expect(publishImpl).toHaveBeenCalledWith(
      packageDirectory,
      packageManifest.name,
    );
  });

  it("fails closed on registry errors instead of guessing that a version is missing", async () => {
    const publishImpl = vi.fn();

    await expect(
      publishPackageIfNeeded(packageDirectory, {
        fetchImpl: vi.fn(
          async () =>
            new Response("Service Unavailable", {
              status: 503,
            }),
        ),
        publishImpl,
      }),
    ).rejects.toThrow(`Registry check for ${packageSpec} failed with HTTP 503`);

    expect(publishImpl).not.toHaveBeenCalled();
  });

  it("accepts a concurrent publish after its own publish attempt fails", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(new Response(null, { status: 200 }));

    await expect(
      publishPackageIfNeeded(packageDirectory, {
        fetchImpl,
        publishImpl: vi.fn(async () => {
          throw new Error("version already exists");
        }),
      }),
    ).resolves.toBe("published");

    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  // Exercise the default transport; never invoke a real package publisher.
  it.each([
    ["client", "", "next"],
    ["react", "", "next"],
    ["widget", "", "next"],
    ["cli", "latest", "next"],
    ["build-core-linux-x64", "", "next"],
    ["build-core-darwin-arm64", "", "next"],
    ["deploy", "", undefined],
    ["account", " preview ", "preview"],
    ["account", "next", "next"],
    ["deploy", "next", "next"],
    ["service-identity", "next", "next"],
  ])(
    "publishes %s with the expected dist-tag",
    async (name, tag, expectedTag) => {
      const directory = path.resolve("packages", name);
      vi.stubEnv("NPM_DIST_TAG", tag);
      vi.mocked(spawn).mockImplementation(() => {
        const child = new EventEmitter();
        queueMicrotask(() => child.emit("exit", 0, null));
        return child;
      });

      await expect(
        publishPackageIfNeeded(directory, {
          fetchImpl: vi.fn(async () => new Response(null, { status: 404 })),
        }),
      ).resolves.toBe("published");

      const args = ["publish", "--access", "public", "--no-git-checks"];
      if (expectedTag) args.push("--tag", expectedTag);
      expect(spawn).toHaveBeenCalledExactlyOnceWith("pnpm", args, {
        cwd: directory,
        stdio: "inherit",
      });
    },
  );

  it("rejects a failed default publisher when the version remains absent", async () => {
    vi.mocked(spawn).mockImplementation(() => {
      const child = new EventEmitter();
      queueMicrotask(() => child.emit("exit", 1, null));
      return child;
    });

    await expect(
      publishPackageIfNeeded(packageDirectory, {
        fetchImpl: vi.fn(async () => new Response(null, { status: 404 })),
      }),
    ).rejects.toThrow("with exit code 1");
  });
});
