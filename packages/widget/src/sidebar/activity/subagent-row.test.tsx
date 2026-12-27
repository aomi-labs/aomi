import { render } from "@testing-library/react";
import type { TaskRunState } from "@aomi-labs/react";
import { expect, it } from "vitest";
import { SubagentRow } from "./subagent-row";

it("shows a finding's references as names, even where the preview cuts one", () => {
  const { container } = render(
    <SubagentRow
      agent={
        {
          agentId: "child",
          label: "Checked Fluid",
          status: "completed",
          message:
            "25 {{asset:USDC}} on {{chain:eip155:42161}} returned 21.8 {{asset:fU",
        } as TaskRunState
      }
    />,
  );
  expect(container).toHaveTextContent("25 USDC on Arbitrum returned 21.8 …");
  expect(container.textContent).not.toContain("{{");
});
