// Runs the page outside Aomi on local copies of Base and Solana:
//   node tests/owner-page/run.mjs [evm|solana]
// BASE_RPC and SOLANA_RPC name other servers to copy from.
// It needs anvil (Foundry) and surfpool, on the path or as ANVIL and SURFPOOL.
// Both copies are started here and stopped again. Nothing is sent to a real
// network; the copies only read from it.
import { spawn } from "node:child_process";
import { resolve } from "node:path";

import { rpc } from "./browser.mjs";

const here = import.meta.dirname;
const COPIES = {
  evm: {
    url: "http://127.0.0.1:18546",
    program: process.env.ANVIL ?? "anvil",
    args: [
      ...["--silent", "-n", "ethereum", "--port", "18546"],
      ...[
        "--fork-url",
        process.env.BASE_RPC ?? "https://base-rpc.publicnode.com",
      ],
      ...["--compute-units-per-second", "260", "--retries", "12"],
      ...["--block-base-fee-per-gas", "10000000"],
    ],
    ready: "eth_blockNumber",
  },
  solana: {
    url: "http://127.0.0.1:18998",
    program: process.env.SURFPOOL ?? "surfpool",
    args: [
      ...["start", "--no-tui", "--no-studio", "--no-deploy"],
      ...["--port", "18998", "--ws-port", "18997"],
      ...[
        "--rpc-url",
        process.env.SOLANA_RPC ?? "https://solana-rpc.publicnode.com",
      ],
    ],
    ready: "getSlot",
  },
};

async function start({ url, program, args, ready }) {
  const copy = spawn(program, args, { stdio: ["ignore", "ignore", "pipe"] });
  let last = "";
  copy.stderr.on("data", (text) => (last = `${last}${text}`.slice(0, 300)));
  const gone = new Promise((_, fail) => {
    copy.on("error", fail);
    copy.on("exit", (code) =>
      fail(new Error(`${program} stopped: ${code}\n${last}`)),
    );
  });
  gone.catch(() => undefined);
  const answers = async () => {
    for (;;) {
      try {
        return await rpc(url, ready);
      } catch {
        await new Promise((done) => setTimeout(done, 300));
      }
    }
  };
  // Surfpool can outlive a polite question. There is nothing to save.
  const stop = () => copy.kill("SIGKILL");
  process.on("exit", stop);
  const block = await Promise.race([answers(), gone]);
  return { block, stop };
}

// However this ends, the copies end with it.
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => process.exit(1));
}

const asked = process.argv.slice(2);
const kinds = asked.length ? asked : Object.keys(COPIES);
const codes = await Promise.all(
  kinds.map(async (kind) => {
    const copy = await start(COPIES[kind]);
    const env = {
      ...process.env,
      BASE_COPY: COPIES.evm.url,
      BASE_BLOCK: String(copy.block),
      SOLANA_COPY: COPIES.solana.url,
    };
    const test = spawn(
      process.execPath,
      ["--test", "--test-reporter=spec", resolve(here, `${kind}.test.mjs`)],
      { env, stdio: "inherit" },
    );
    const code = await new Promise((done) => test.on("exit", done));
    copy.stop();
    return code;
  }),
);
process.exitCode = codes.every((code) => code === 0) ? 0 : 1;
