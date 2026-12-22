// Run only in a fresh, offline sandbox with no account or provider credentials.
import { execFile } from "node:child_process";
import { cp, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const exec = promisify(execFile);
const bad = (error: string) => Response.json({ error }, { status: 422 });

export async function compile(request: Request) {
  const draft = await request.json().catch(() => null);
  if (!draft) return bad("Expected a package draft.");
  const root = await mkdtemp(join(tmpdir(), "build-"));
  const sdk = process.env.AOMI_SDK_ROOT ?? "/workspace/aomi-sdk";
  const binary =
    process.env.AOMI_BUILD_CORE ?? join(sdk, "target/release/aomi-build-core");
  const file = join(root, "bundle.tar");
  const target = join(root, "target");
  try {
    // Only the image bake writes to the seed. Jobs never share a writable target.
    if (draft.rust && process.env.AOMI_TARGET_SEED)
      await cp(process.env.AOMI_TARGET_SEED, target, {
        recursive: true,
        preserveTimestamps: true,
      });
    const job = exec(
      binary,
      ["build", "--draft", "-", "--offline", "--out", file],
      {
        cwd: root,
        timeout: 90000,
        maxBuffer: 512 * 1024,
        env: {
          // The untrusted crate must never see the container run capability.
          PATH: process.env.PATH,
          HOME: process.env.HOME,
          RUSTUP_HOME: process.env.RUSTUP_HOME,
          RUSTUP_TOOLCHAIN: process.env.RUSTUP_TOOLCHAIN,
          CARGO_HOME: process.env.CARGO_HOME,
          TMPDIR: root,
          AOMI_SDK_ROOT: sdk,
          CARGO_BUILD_JOBS: "2",
          CARGO_TARGET_DIR: process.env.AOMI_BAKE_TARGET ?? target,
        },
      },
    );
    job.child.stdin!.end(JSON.stringify(draft));
    const { digest, tests } = JSON.parse((await job).stdout);
    const bytes = await readFile(file);
    if (bytes.length > 10 * 1024 * 1024)
      return bad("The bundle exceeds the release size limit.");
    return new Response(bytes, {
      headers: {
        "content-type": "application/x-tar",
        "x-aomi-tests": String(tests.passed),
        "x-aomi-digest": digest,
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
