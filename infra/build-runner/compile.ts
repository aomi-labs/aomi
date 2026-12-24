// Run only in a fresh, offline sandbox with no account or provider credentials.
import { execFile } from "node:child_process";
import { cp, mkdtemp, readFile, rm, stat } from "node:fs/promises";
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
    // rustc can read files during compilation. Keep it outside the supervisor UID.
    const isolated = process.env.AOMI_COMPILE_ONLY === "1";
    if (isolated) await exec("chown", ["-R", "65534:65534", root]);
    const args = ["build", "--draft", "-", "--offline", "--out", file];
    const job = exec(
      isolated ? "setpriv" : binary,
      isolated
        ? [
            "--reuid=65534",
            "--regid=65534",
            "--clear-groups",
            "--no-new-privs",
            binary,
            ...args,
          ]
        : args,
      {
        cwd: root,
        timeout: process.env.AOMI_BAKE_TARGET ? 300000 : 90000,
        maxBuffer: 512 * 1024,
        env: {
          // The untrusted crate must never see the container run capability.
          PATH: process.env.PATH,
          HOME: isolated ? root : process.env.HOME,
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
    if ((await stat(file)).size > 10 * 1024 * 1024)
      return bad("The bundle exceeds the release size limit.");
    return new Response(await readFile(file), {
      headers: {
        "content-type": "application/x-tar",
        "x-aomi-tests": String(tests.passed),
        "x-aomi-digest": digest,
        "cache-control": "no-store",
      },
    });
  } catch (error) {
    return compileFailure(error);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

// Resource limits are deterministic draft failures. Retrying the same source
// would charge the owner again without a chance to fix it.
export function compileFailure(error: unknown) {
  const failure = error as NodeJS.ErrnoException & {
    killed?: boolean;
    signal?: string;
    stdout?: string;
    stderr?: string;
  };
  if (failure.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER")
    return bad(
      "Compiler output exceeded 512 KiB. Reduce the source or its diagnostics.",
    );
  if (failure.killed && failure.signal === "SIGTERM")
    return bad(
      "Compilation exceeded the time limit. Simplify the package before checking again.",
    );
  try {
    const { error, cases } = JSON.parse(failure.stdout || failure.stderr || "");
    const detail = cases?.find(
      (c: { result: string }) => c.result === "fail",
    )?.message;
    const message = detail ? error.message + " — " + detail : error.message;
    const clean = message.replace(
      /\/(?:tmp|workspace|home|root|usr|opt|var|rustc)\/[^\s:"'()<>]+/g,
      (path: string) => path.slice(path.lastIndexOf("/") + 1),
    );
    return bad(detail ? clean.slice(0, 1500) : clean.slice(-1500));
  } catch {
    // Never pass through unstructured process errors or stderr.
    return Response.json({ error: "compiler_unavailable" }, { status: 503 });
  }
}
