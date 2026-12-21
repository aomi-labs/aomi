// Run only in a fresh, offline sandbox with no account or provider credentials.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";

const exec = promisify(execFile);
const bad = (error: string) => Response.json({ error }, { status: 422 });
const slug = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

export async function compile(request: Request) {
  const input = await request.json().catch(() => null);
  if (
    !input ||
    ![
      input.name,
      input.publisher,
      input.description,
      input.skill,
      input.version,
    ].every((v) => typeof v === "string" && v.trim() && v.length <= 16000) ||
    !slug.test(input.name) ||
    input.name.length > 64 ||
    !/^[a-zA-Z0-9_-]{1,64}$/.test(input.publisher) ||
    !/^\d+\.\d+\.\d+$/.test(input.version) ||
    input.description.length > 240 ||
    (input.rust !== undefined &&
      (typeof input.rust !== "string" ||
        !input.rust.trim() ||
        !input.fixture ||
        typeof input.fixture !== "object" ||
        Array.isArray(input.fixture)))
  ) {
    return bad(
      "Check the package name, version, description, instructions and optional Rust fixture.",
    );
  }
  const { name, publisher, skill, version, description, rust, fixture } = input;
  const root = await mkdtemp(join(tmpdir(), "build-"));
  const sdk = process.env.AOMI_SDK_ROOT ?? "/workspace/aomi-sdk";
  const binary =
    process.env.AOMI_BUILD_CORE ?? join(sdk, "target/release/aomi-build-core");
  const cwd = join(root, "project");
  const folder = join(cwd, "packages", name);
  const options = { timeout: 90000, maxBuffer: 512 * 1024 };
  const core = async (...args: string[]) =>
    JSON.parse((await exec(binary, args, { cwd: root, ...options })).stdout);
  try {
    await core("init", "project", "--publisher", publisher, "--name", name);
    const yaml = join(folder, "aomi.yaml");
    // Preserve SDK defaults without depending on the wording of scaffold comments.
    const manifest = Bun.YAML.parse(await readFile(yaml, "utf8")) as {
      package: {
        version: string;
        description: string;
        skills: { description: string }[];
      };
    };
    manifest.package.version = version;
    manifest.package.description = description.trim();
    manifest.package.skills[0].description = description.trim();
    await writeFile(yaml, JSON.stringify(manifest, null, 2));
    await writeFile(join(folder, "skills", name + ".md"), skill);
    const flags: string[] = [];
    if (rust) {
      await core("tool", "add", "lookup", "--package", folder);
      const cargo = join(folder, "Cargo.toml");
      await writeFile(
        cargo,
        (await readFile(cargo, "utf8")).replace(
          /^aomi-sdk = .*$/m,
          () =>
            "aomi-sdk = { path = " + JSON.stringify(join(sdk, "sdk")) + " }",
        ),
      );
      await copyFile(join(sdk, "Cargo.lock"), join(folder, "Cargo.lock"));
      await writeFile(join(folder, "src/lib.rs"), rust);
      await mkdir(join(folder, "fixtures"), { recursive: true });
      await writeFile(
        join(folder, "fixtures/browser.json"),
        JSON.stringify(fixture),
      );
      await exec(
        "cargo",
        [
          "build",
          "--offline",
          "--release",
          "--target",
          "wasm32-wasip2",
          "--jobs",
          "2",
        ],
        { cwd: folder, ...options },
      );
      flags.push(
        "--wasm",
        join(
          folder,
          "target/wasm32-wasip2/release",
          name.replaceAll("-", "_") + ".wasm",
        ),
      );
    }
    const check = await core("doctor", cwd);
    if (!check.ok) return bad(JSON.stringify(check.findings).slice(0, 1500));
    const result = await core("test", folder, ...flags);
    if (result.failed || (rust && result.passed !== 1))
      return bad(JSON.stringify(result.cases).slice(0, 1500));
    const file = join(root, "bundle.tar");
    await core("pack", folder, ...flags, "--out", file);
    const bytes = await readFile(file);
    if (bytes.length > 10 * 1024 * 1024)
      return bad("The bundle exceeds the release size limit.");
    return new Response(bytes, {
      headers: {
        "content-type": "application/x-tar",
        "x-aomi-tests": String(result.passed),
        "x-aomi-digest": result.digest,
        "cache-control": "no-store",
      },
    });
  } catch (error) {
    const failure = error as { stdout?: string; stderr?: string };
    const output = (failure.stdout || failure.stderr || "").trim();
    try {
      return bad(JSON.parse(output).error.message.slice(0, 1500));
    } catch {
      return bad(
        output.slice(-1500) || "Build failed. Check your source and retry.",
      );
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}
