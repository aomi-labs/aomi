import { act, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const gate = vi.hoisted(() => ({ signedIn: false }));
const get = vi.hoisted(() => vi.fn());
const preload = vi.hoisted(() => vi.fn());

vi.mock("@aomi-labs/widget/host-composition", () => ({
  AomiSheet: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  CommitSignPanel: () => <p>review</p>,
  LoadingPane: ({ label }: { label: string }) => <p>{label}</p>,
  SheetHeader: ({ title }: { title: string }) => <h2>{title}</h2>,
  preloadCommitSignPanel: preload,
}));
vi.mock("@/components/shell/standalone-page", () => ({
  StandalonePage: ({ children }: { children: ReactNode }) =>
    gate.signedIn ? <>{children}</> : <p>restoring</p>,
}));
vi.mock("@/lib/portal-client", () => ({
  createPortalAomi: () => ({ commits: { get } }),
}));

import { SignCommitClient } from "./sign-commit-client";

const handle = { close: vi.fn() };

beforeEach(() => {
  gate.signedIn = false;
  get.mockReset();
  preload.mockReset();
});

describe("SignCommitClient", () => {
  it("reads the commit and loads the review while the session restores", async () => {
    get.mockResolvedValue(handle);
    const { rerender } = render(<SignCommitClient commitRef="c-1" />);
    expect(get).toHaveBeenCalledWith("c-1");
    expect(preload).toHaveBeenCalledOnce();

    gate.signedIn = true;
    rerender(<SignCommitClient commitRef="c-1" />);
    expect(await screen.findByText("review")).toBeTruthy();
    expect(get).toHaveBeenCalledOnce();
  });

  it("reads again once signed in when the early read failed", async () => {
    get.mockRejectedValueOnce(new Error("unauthenticated"));
    get.mockResolvedValueOnce(handle);
    const { rerender } = render(<SignCommitClient commitRef="c-1" />);
    await act(() => Promise.resolve());

    gate.signedIn = true;
    rerender(<SignCommitClient commitRef="c-1" />);
    expect(await screen.findByText("review")).toBeTruthy();
    expect(get).toHaveBeenCalledTimes(2);
  });
});
