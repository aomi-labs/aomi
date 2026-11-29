import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SettingsModal } from "@/account/settings-modal";

const session = vi.hoisted(() => ({
  status: "ready" as "ready" | "anonymous" | "establishing" | "error",
  retry: vi.fn(),
}));

vi.mock("@/account/aomi-session-bridge", () => ({
  useAomiSession: () => session,
}));

vi.mock("@/wallet/context", () => ({
  useAomiWalletKit: () => ({
    identity: { isConnected: true },
    connect: vi.fn(),
  }),
}));

vi.mock("./general-settings", () => ({
  GeneralSettings: ({
    onManageAccount,
    onViewBilling,
  }: {
    onManageAccount: () => void;
    onViewBilling: () => void;
  }) => (
    <div>
      General content
      <button type="button" onClick={onManageAccount}>
        Manage account
      </button>
      <button type="button" onClick={onViewBilling}>
        View billing
      </button>
    </div>
  ),
}));

vi.mock("./account-settings", () => ({
  AccountSettings: () => <div>Account content</div>,
}));

vi.mock("@/account/usage/billing-settings", () => ({
  BillingSettings: ({ initialTopUp }: { initialTopUp?: boolean }) => (
    <div data-topup={String(initialTopUp)}>Billing content</div>
  ),
}));

vi.mock("@/account/policy/policy-page", () => ({
  PolicyPage: () => <div>Policy content</div>,
}));

vi.mock("@/account/connections/connections-settings", () => ({
  ConnectionsSettings: () => <div>Connections content</div>,
}));

vi.mock("@/account/policies/policies-settings", () => ({
  PoliciesSettings: ({ active }: { active?: boolean }) => (
    <div data-active={String(active)}>Policies content</div>
  ),
}));

describe("SettingsModal directory shell", () => {
  afterEach(() => {
    session.status = "ready";
  });

  it("closes on Escape", () => {
    const onClose = vi.fn();
    render(<SettingsModal onClose={onClose} />);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("waits for sign-in before showing the requested credit top-up", () => {
    session.status = "anonymous";
    const view = render(
      <SettingsModal initialTab="usage" initialTopUp onClose={vi.fn()} />,
    );
    expect(screen.queryByText("Billing content")).toBeNull();
    session.status = "ready";
    view.rerender(
      <SettingsModal initialTab="usage" initialTopUp onClose={vi.fn()} />,
    );
    expect(screen.getByText("Billing content")).toHaveAttribute(
      "data-topup",
      "true",
    );
  });

  it("opens with General selected in the settings navigation", () => {
    render(<SettingsModal onClose={vi.fn()} />);
    expect(screen.getByRole("dialog", { name: "Settings" })).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Settings sections" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "General" })).toHaveAttribute("aria-pressed", "true");
  });

  it("switches sections from both the sidebar and in-content actions", async () => {
    render(<SettingsModal onClose={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "Account" }));
    expect(await screen.findByText("Account content")).toBeTruthy();
    expect(screen.queryByText("Wallets and sign-in methods")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "General" }));
    fireEvent.click(screen.getByRole("button", { name: "Safety" }));
    expect(screen.getByText("Policy content")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Safety" })).toBeTruthy();
    expect(screen.queryByText("Guard policy for new chats")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Connections" }));
    expect(await screen.findByText("Connections content")).toBeTruthy();
    expect(
      screen.queryByText("Apps, bots and terminals that use your account"),
    ).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "General" }));
    fireEvent.click(screen.getByRole("button", { name: "View billing" }));
    expect(screen.getByText("Billing content")).toBeTruthy();
    expect(screen.queryByText("Plan, balance, usage and payments")).toBeNull();
  });

  it("lists Policies after Connections, apart from Safety, and tells it when it is in front", async () => {
    render(<SettingsModal onClose={vi.fn()} />);
    const nav = screen.getByRole("navigation", { name: "Settings sections" });
    expect(
      Array.from(nav.querySelectorAll("button")).map(
        (button) => button.textContent,
      ),
    ).toEqual([
      "General",
      "Account",
      "Connections",
      "Policies",
      "Safety",
      "Billing",
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Policies" }));
    expect(screen.getByRole("heading", { name: "Policies" })).toBeTruthy();
    expect(
      screen.queryByText("What your agent wallets may spend, and where"),
    ).toBeNull();
    expect(await screen.findByText("Policies content")).toHaveAttribute(
      "data-active",
      "true",
    );
    // Safety keeps its own page; a visited tab stays mounted behind it.
    fireEvent.click(screen.getByRole("button", { name: "Safety" }));
    expect(screen.getByText("Policy content")).toBeTruthy();
    expect(screen.getByText("Policies content")).toHaveAttribute(
      "data-active",
      "false",
    );
  });


  it("closes from the sidebar control", () => {
    const onClose = vi.fn();
    render(<SettingsModal onClose={onClose} />);

    fireEvent.click(screen.getByRole("button", { name: "Close settings" }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("closes when an account session ends while settings is open", () => {
    const onClose = vi.fn();
    const view = render(
      <SettingsModal onClose={onClose} initialTab="account" />,
    );

    session.status = "establishing";
    view.rerender(<SettingsModal onClose={onClose} initialTab="account" />);
    expect(onClose).not.toHaveBeenCalled();

    session.status = "anonymous";
    view.rerender(<SettingsModal onClose={onClose} initialTab="account" />);
    expect(onClose).toHaveBeenCalledOnce();
  });
  it("keeps visited account content mounted during a refresh", () => {
    const view = render(
      <SettingsModal onClose={vi.fn()} initialTab="account" />,
    );
    const content = screen.getByText("Account content");
    fireEvent.click(screen.getByRole("button", { name: "General" }));
    expect(content).toBeInTheDocument();
    expect(content).not.toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Account" }));
    session.status = "establishing";
    view.rerender(<SettingsModal onClose={vi.fn()} initialTab="account" />);
    expect(screen.getByText("Account content")).toBe(content);
    expect(content).toBeVisible();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("shows a centered spinner while the first session is restoring", () => {
    session.status = "establishing";
    render(<SettingsModal onClose={vi.fn()} />);
    expect(
      screen.getByRole("status", { name: "Connecting your account" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("General content")).toBeNull();
  });
});
