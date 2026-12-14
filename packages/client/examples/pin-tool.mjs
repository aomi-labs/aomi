// Run from a project with @aomi-labs/client installed, then commit the reviewed output.
// node pin-tool.mjs evm_stage_tx > evm-stage-tx.ts
import { Aomi } from "@aomi-labs/client/v2";
const client = new Aomi();
const { name, input_schema } = await client.tools.get(process.argv[2]);
if (!input_schema) throw new Error("Missing tool schema");
console.log(
  "export const tool = " +
    JSON.stringify({ name, input_schema }, null, 2) +
    " as const;",
);
