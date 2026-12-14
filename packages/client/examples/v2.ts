import { Aomi, oauth } from "@aomi-labs/client/v2";
import type { AomiOAuthGrantManager } from "@aomi-labs/client";

export async function preview(sender: string, to: string) {
  const client = new Aomi({ environment: "staging" });
  const plan = client.program();
  const staged = plan.call("evm_stage_tx", {
    chain_id: 8453,
    to,
    data: "0x",
    value: "0",
    description: "Test transfer",
  });
  plan.simulate("evm", staged.field("steps"));
  const result = await client.run({ plan, sender });
  return result.singleBuild();
}

export async function unsigned(manager: AomiOAuthGrantManager, id: string) {
  const client = new Aomi({ environment: "staging", auth: oauth(manager) });
  const build = await client.builds.get(id);
  if (!build.can.retrieve) throw new Error(build.actions.retrieve.reason);
  return build.retrieve({ payment: { method: "credits", maxPrice: "0.05" } });
}

// Type checks for package consumers. Never execute these calls.
function invalid(client: Aomi) {
  // @ts-expect-error a request has exactly one source
  void client.run({ program: "return $x", plan: client.program() });
  // @ts-expect-error a legacy agent credential is not a project key
  new Aomi({ apiKey: "legacy" });
  // @ts-expect-error a payment choice requires an explicit upper limit
  new Aomi({ payment: { method: "credits" } });
  const quote = client.program().call<{ out: string }>("quote", {});
  // @ts-expect-error the declared result type has no such field
  quote.field("missing");
}
void invalid;

import { bindTool } from "@aomi-labs/client/v2";

export async function customer(
  apiKey: `aomi_pk_${string}`,
  sender: string,
  to: string,
) {
  const client = new Aomi({ apiKey, environment: "staging" });
  const result = await client.tx({ chain: 8453, to, value: "0" }, { sender });
  return result
    .singleBuild()
    .retrieve({ payment: { method: "project", maxPrice: "0.05" } });
}
export async function followUp(manager: AomiOAuthGrantManager) {
  const client = new Aomi({ auth: oauth(manager), environment: "staging" });
  const result = await client.chat("Which chains do you support?");
  return result.session.chat("Which of those use an EVM wallet?");
}
export async function pinnedExample(client: Aomi) {
  const bound = await bindTool(client, {
    name: "quote",
    input_schema: {
      type: "object",
      properties: { amount: { type: "string" } },
      required: ["amount"],
    },
  });
  // @ts-expect-error the pinned tool takes exact string amounts
  if (false) void bound.call({ amount: 1 });
  return bound.call({ amount: "1" });
}
