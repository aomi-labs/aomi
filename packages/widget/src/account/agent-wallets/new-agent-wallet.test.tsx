import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import * as Dialog from "@radix-ui/react-dialog";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { NewAgentWalletStep } from "./new-agent-wallet";

vi.mock("./use-refresh-wallets", () => ({
  useRefreshWallets: () => async () => undefined,
}));

let bodies: unknown[] = [];
let stopped: string[];
let refusal: Response | undefined;
beforeEach(() => {
  bodies = [];
  stopped = [];
  refusal = undefined;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (!init?.body)
        return Response.json({ deposits_stopped: stopped, wallets: [] });
      bodies.push(JSON.parse(String(init.body)));
      if (refusal) return refusal;
      return Response.json({
        id: "g-1",
        name: "Agent wallet",
        created_at: 1,
        addresses: [],
        connections: [],
      });
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderStep() {
  const onDone = vi.fn();
  render(
    <Dialog.Root open>
      <Dialog.Content>
        <NewAgentWalletStep onDone={onDone} onClose={() => undefined} />
      </Dialog.Content>
    </Dialog.Root>,
  );
  return onDone;
}

const chain = (name: string) => screen.getByRole("radio", { name });
const create = () =>
  act(async () =>
    fireEvent.click(screen.getByRole("button", { name: "Create wallet" })),
  );

describe("New agent wallet", () => {
  it("creates EVM and SVM addresses by default", async () => {
    const onDone = renderStep();
    expect(chain("EVM + SVM")).toHaveAttribute("aria-checked", "true");
    await create();
    expect(bodies).toEqual([
      {
        id: expect.any(String),
        name: "Agent wallet",
        families: ["evm", "svm"],
      },
    ]);
    expect(onDone).toHaveBeenCalled();
  });

  it("creates only the family picked", async () => {
    renderStep();
    fireEvent.click(chain("EVM"));
    await create();
    expect(bodies).toEqual([
      { id: expect.any(String), name: "Agent wallet", families: ["evm"] },
    ]);
  });

  it("offers only EVM while Solana is stopped", async () => {
    stopped = ["svm"];
    renderStep();
    expect(
      await screen.findByText("New Solana wallets are stopped for now."),
    ).toBeVisible();
    expect(chain("EVM")).toHaveAttribute("aria-checked", "true");
    expect(chain("EVM + SVM")).toBeDisabled();
    expect(chain("SVM")).toBeDisabled();
    await create();
    expect(bodies).toEqual([expect.objectContaining({ families: ["evm"] })]);
  });

  it.each([
    [429, "agent_wallet_limit", /5 agent wallets a day/],
    [409, "solana_wallets_stopped", /Pick EVM/],
    [502, "agent_wallet_provider_error", /Try again/],
  ])("stays open and says why on %i %s", async (status, code, text) => {
    const onDone = renderStep();
    refusal = Response.json({ error: code }, { status });
    await create();
    expect(screen.getByRole("alert")).toHaveTextContent(text);
    expect(onDone).not.toHaveBeenCalled();
    refusal = undefined;
    await create();
    // The same id, so a create that did land answers its wallet.
    const [first, second] = bodies as { id: string }[];
    expect(second!.id).toBe(first!.id);
    expect(onDone).toHaveBeenCalled();
  });

  it("keeps the last family selected when it is clicked again", async () => {
    renderStep();
    fireEvent.click(chain("SVM"));
    fireEvent.click(chain("SVM"));
    expect(chain("SVM")).toHaveAttribute("aria-checked", "true");
    expect(
      screen
        .getAllByRole("radio")
        .filter((radio) => radio.getAttribute("aria-checked") === "true"),
    ).toHaveLength(1);
    await create();
    expect(bodies).toEqual([
      { id: expect.any(String), name: "Agent wallet", families: ["svm"] },
    ]);
  });
});
