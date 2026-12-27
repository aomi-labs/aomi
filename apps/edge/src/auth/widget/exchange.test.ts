// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import {
  createDefaultProviderCredentialVerifiers,
  getWidgetProvider,
  privyWidgetDescriptor,
} from "@aomi-labs/account/providers";
import contract from "../../../agent-wallets.json";
import { verifyWidgetProviderCredential } from "./exchange";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

it("agrees with the release contract on enabled human logins and the login app", async () => {
  vi.stubEnv("PRIVY_APP_ID", "login-app");
  expect(contract).toEqual({
    version: 1,
    embeddedLogin: "privy",
    agentLogin: false,
  });
  expect(Object.keys(createDefaultProviderCredentialVerifiers())).toEqual([
    contract.embeddedLogin,
  ]);
  const provider = getWidgetProvider(contract.embeddedLogin);
  expect(provider?.policy.widgetEnabled).toBe(true);
  const scope = { issuerEnvironment: "privy:prod", tenantId: "login-app" };
  expect(provider?.acceptsIdentity(scope)).toBe(true);
  expect(provider?.acceptsIdentity({ ...scope, tenantId: "agent-app" })).toBe(
    contract.agentLogin,
  );
  await expect(
    verifyWidgetProviderCredential({
      provider: "agent",
      environment: "prod",
      provider_token: "unused",
      expected_subject: "current",
      instance_id: "login-app",
    }),
  ).rejects.toMatchObject({ code: "unknown_provider" });
});

it("checks the selected subject and instance before issuing or linking a session", async () => {
  vi.stubEnv("PRIVY_APP_ID", "login-app");
  vi.spyOn(privyWidgetDescriptor, "verifyWidgetCredential").mockResolvedValue({
    provider: "privy",
    issuerEnvironment: "privy:prod",
    tenantId: "login-app",
    subject: "current",
    expiresAt: 2_000_000_000,
    metadata: {},
    walletAttestations: [],
  });
  const selected = {
    provider: "privy",
    environment: "prod",
    provider_token: "fixture",
    expected_subject: "current",
    instance_id: "login-app",
  };
  for (const missing of [
    { expected_subject: undefined },
    { instance_id: undefined },
    { expected_subject: "" },
    { instance_id: "" },
  ]) {
    await expect(
      verifyWidgetProviderCredential({ ...selected, ...missing }),
    ).rejects.toMatchObject({ code: "invalid_request" });
  }
  expect(privyWidgetDescriptor.verifyWidgetCredential).not.toHaveBeenCalled();
  await expect(verifyWidgetProviderCredential(selected)).resolves.toMatchObject(
    {
      identity: { subject: "current", tenantId: "login-app" },
    },
  );
  for (const changed of [
    { expected_subject: "previous" },
    { instance_id: "other-app" },
  ]) {
    await expect(
      verifyWidgetProviderCredential({ ...selected, ...changed }),
    ).rejects.toMatchObject({ code: "invalid_provider_credential" });
  }
});
