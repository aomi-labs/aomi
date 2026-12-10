import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BackendError, DeployError } from "@aomi-labs/deploy";
import { RequiredSecretsCheckError } from "@aomi-labs/internal";

import { createFailurePipeline } from "./pipeline";
import { getAppRelease } from "./route";

const context = {
  routeFamily: "/api/build/deployments/deploy",
  operation: "launch.deploy",
  method: "POST",
};

/** The one destination: a structured `console.error` line per failure. */
let consoleError: ReturnType<typeof vi.spyOn>;
const logged = (message: string) =>
  consoleError.mock.calls.filter(([first]) => first === message);

describe("three-layer failure pipeline", () => {
  beforeEach(() => {
    consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
    vi.unstubAllEnvs();
  });

  it("identifies, classifies, and routes a service-credential rejection once", async () => {
    const error = new BackendError(
      "deploy",
      401,
      "private message",
      "private body",
    );
    const result = createFailurePipeline("portal").handle({
      source: "launch",
      error,
      context,
    });

    expect(result).toMatchObject({
      action: "issue",
      reason: "service_credential_rejected",
      responseStatus: 401,
      responseError: "private message",
      upstream: "rust",
      upstreamStatus: 401,
    });
    await expect(result.response.json()).resolves.toEqual({
      error: "private message",
    });
    expect(consoleError).toHaveBeenCalledOnce();
    expect(logged("app.exception")).toHaveLength(1);
  });

  it("preserves an expected launch response and routes it nowhere", async () => {
    const result = createFailurePipeline("portal").handle({
      source: "launch",
      error: new DeployError("INVALID_REQUEST", "invalid release"),
      context,
    });

    expect(result).toMatchObject({ action: "ignore", responseStatus: 400 });
    await expect(result.response.json()).resolves.toEqual({
      error: "invalid release",
    });
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("prints an opt-in expected diagnostic only to the development console", async () => {
    vi.stubEnv("NODE_ENV", "development");
    const consoleWarn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const result = createFailurePipeline("portal").handle({
      source: "expected",
      response: { status: 401, error: "invalid_wallet_signature" },
      context: {
        routeFamily: "/v1/account/wallets/link",
        operation: "wallet.link",
        method: "POST",
      },
      localDiagnostic: {
        kind: "wallet.signature_mismatch",
        attributes: {
          expected_address: "0x1234...5678",
          recovered_address: null,
          chain_id: 1,
          message_matches: false,
        },
      },
    });

    expect(result.action).toBe("ignore");
    await expect(result.response.json()).resolves.toEqual({
      error: "invalid_wallet_signature",
    });
    expect(consoleWarn).toHaveBeenCalledWith(
      "app.expected_failure",
      expect.objectContaining({
        service: "portal",
        route_family: "/v1/account/wallets/link",
        operation: "wallet.link",
        diagnostic: "wallet.signature_mismatch",
        expected_address: "0x1234...5678",
        recovered_address: null,
      }),
    );
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("keeps an opt-in expected diagnostic silent outside development", () => {
    vi.stubEnv("NODE_ENV", "production");
    const consoleWarn = vi.spyOn(console, "warn").mockImplementation(() => {});

    createFailurePipeline("portal").handle({
      source: "expected",
      response: { status: 400, error: "invalid_request" },
      context,
      localDiagnostic: { kind: "request.invalid" },
    });

    expect(consoleWarn).not.toHaveBeenCalled();
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("drops an invalid local diagnostic without changing the response", async () => {
    vi.stubEnv("NODE_ENV", "development");
    const consoleWarn = vi.spyOn(console, "warn").mockImplementation(() => {});

    const result = createFailurePipeline("portal").handle({
      source: "expected",
      response: { status: 400, error: "invalid_request" },
      context,
      localDiagnostic: {
        kind: "request.invalid",
        attributes: { detail: "x".repeat(161) },
      },
    });

    await expect(result.response.json()).resolves.toEqual({
      error: "invalid_request",
    });
    expect(consoleWarn).not.toHaveBeenCalled();
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("does not let a broken expected-failure console change routing", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.spyOn(console, "warn").mockImplementation(() => {
      throw new Error("console unavailable");
    });

    expect(() =>
      createFailurePipeline("portal").handle({
        source: "expected",
        response: { status: 400, error: "invalid_request" },
        context,
        localDiagnostic: { kind: "request.invalid" },
      }),
    ).not.toThrow();
  });

  it("routes an upstream 5xx to one structured log", async () => {
    const result = createFailurePipeline("build").handle({
      source: "launch",
      error: new BackendError("deploy", 503, "private", "private body"),
      context,
    });

    expect(result.action).toBe("log");
    await expect(result.response.json()).resolves.toEqual({
      error: "private",
    });
    expect(logged("app.upstream_failure")).toHaveLength(1);
    expect(logged("app.exception")).toHaveLength(0);
  });

  it("logs the original network cause's type", () => {
    const cause = new TypeError("socket refused");
    createFailurePipeline("portal").handle({
      source: "launch",
      error: new BackendError("deploy", 0, "request failed", undefined, {
        cause,
      }),
      context,
    });
    expect(logged("app.exception")).toEqual([
      ["app.exception", expect.objectContaining({ error_type: "TypeError" })],
    ]);
  });

  it("forwards the Manager's structured deploy_error on the owned response", async () => {
    const deployError = {
      code: "github_app_permission_missing",
      message: "The Aomi GitHub App cannot dispatch the deployment workflow",
      hint: "Grant the Aomi GitHub App `actions: write` on the platform repository, then retry.",
      retryable: false,
      details: { permission: "actions:write" },
    };
    const publicDeployError = {
      code: deployError.code,
      hint: deployError.hint,
      retryable: false,
    };
    const result = createFailurePipeline("build").handle({
      source: "launch",
      error: new BackendError(
        "deploy",
        502,
        "deploy failed (502)",
        JSON.stringify({
          ok: false,
          error: "GitHub deployment request returned HTTP 403",
          error_code: "github_app_permission_missing",
          deploy_error: deployError,
        }),
      ),
      context,
    });

    expect(result).toMatchObject({
      action: "log",
      reason: "upstream_response_failed",
      responseStatus: 502,
      responseCode: "github_app_permission_missing",
      responseRetryable: false,
      responseDeployError: publicDeployError,
    });
    await expect(result.response.json()).resolves.toEqual({
      error: "GitHub deployment request returned HTTP 403",
      code: "github_app_permission_missing",
      retryable: false,
      deployError: publicDeployError,
    });
  });

  it("recognizes required-secret failures across deploy package entrypoints", () => {
    const error = new RequiredSecretsCheckError({
      upstream: "github",
      upstreamStatus: 503,
    });
    const result = createFailurePipeline("portal").handle({
      source: "launch",
      error,
      context,
    });

    expect(result).toMatchObject({
      action: "log",
      upstream: "github",
      upstreamStatus: 503,
      responseStatus: 503,
      responseError: "Unable to verify required secrets. Try again.",
    });
    expect(logged("app.upstream_failure")).toHaveLength(1);
  });

  it("prints the original Issue and safe context in development", () => {
    vi.stubEnv("NODE_ENV", "development");
    const error = new Error("database connection refused");

    createFailurePipeline("portal").handle({
      source: "local",
      error,
      context: {
        routeFamily: "/api/account/private-user-id",
        operation: "account.lookup",
        method: "GET",
      },
    });

    expect(consoleError).toHaveBeenCalledWith(
      "app.exception",
      expect.objectContaining({
        service: "portal",
        route_family: "/api/account/:param",
        operation: "account.lookup",
      }),
      error,
    );
  });

  it("logs uncaught framework errors as exceptions", () => {
    const error = new Error("uncaught");
    createFailurePipeline("build").handle({
      source: "uncaught",
      error,
      context: { routeFamily: "/ssr", operation: "start.render_error" },
    });
    expect(logged("app.exception")).toHaveLength(1);
  });

  it("does not let a broken local console change routing", () => {
    vi.stubEnv("NODE_ENV", "development");
    consoleError.mockImplementation(() => {
      throw new Error("console unavailable");
    });
    expect(() =>
      createFailurePipeline("build").handle({
        source: "local",
        error: new Error("original"),
        context,
      }),
    ).not.toThrow();
  });

  it.each([101, 204, 205, 304])(
    "normalizes invalid response status %i without throwing",
    async (status) => {
      const result = createFailurePipeline("portal").handle({
        source: "expected",
        response: { status, error: "invalid_request" },
        context,
      });

      expect(result.responseStatus).toBe(500);
      expect(result.response.status).toBe(500);
      await expect(result.response.json()).resolves.toEqual({
        error: "invalid_request",
      });
    },
  );

  it("falls back safely when source identification throws", async () => {
    const identificationError = new Error("broken deploy error shape");
    const error = Object.create(null, {
      code: {
        get() {
          throw identificationError;
        },
      },
    });

    const result = createFailurePipeline("portal").handle({
      source: "launch",
      error,
      context,
    });

    expect(result).toMatchObject({
      action: "issue",
      responseStatus: 500,
      responseError: "internal_error",
    });
    await expect(result.response.json()).resolves.toEqual({
      error: "internal_error",
    });
    expect(logged("app.exception")).toHaveLength(1);
  });

  it("captures invalid context under a fixed safe fallback", () => {
    const error = new Error("database unavailable");

    createFailurePipeline("portal").handle({
      source: "local",
      error,
      context: {
        routeFamily: "private route with spaces",
        operation: "INVALID OPERATION",
      },
    });

    expect(logged("app.exception")).toEqual([
      [
        "app.exception",
        expect.objectContaining({
          route_family: "/observability",
          operation: "observability.invalid_context",
        }),
      ],
    ]);
  });

  it("accepts the root route family", () => {
    createFailurePipeline("portal").handle({
      source: "local",
      error: new Error("root failed"),
      context: { routeFamily: "/", operation: "root.request" },
    });

    expect(consoleError).toHaveBeenCalledWith(
      "app.exception",
      expect.objectContaining({ route_family: "/" }),
    );
  });

  it("keeps the 499/500 upstream boundary exact", () => {
    const pipeline = createFailurePipeline("portal");
    const rejected = pipeline.handle({
      source: "upstream_response",
      upstream: "rust",
      status: 499,
      context,
    });
    const failed = pipeline.handle({
      source: "upstream_response",
      upstream: "rust",
      status: 500,
      context,
    });

    expect(rejected.action).toBe("ignore");
    expect(failed.action).toBe("log");
  });

  it("logs only safe attributes and the error type in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("VERCEL_GIT_COMMIT_SHA", "abcdef0123456789");
    const error = new Error("private database detail");

    createFailurePipeline("portal").handle({
      source: "local",
      error,
      context,
    });

    expect(consoleError).toHaveBeenCalledWith(
      "app.exception",
      expect.objectContaining({
        service: "portal",
        release: "portal@abcdef0123456789",
        error_type: "Error",
      }),
    );
    expect(JSON.stringify(consoleError.mock.calls)).not.toContain(
      "private database detail",
    );
    expect(consoleError).not.toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      error,
    );
  });
});

describe("getAppRelease", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("names the service and a safe deployed commit", () => {
    vi.stubEnv("VERCEL_GIT_COMMIT_SHA", "abcdef0123456789");
    expect(getAppRelease("build")).toBe("build@abcdef0123456789");
    vi.stubEnv("VERCEL_GIT_COMMIT_SHA", "not a sha");
    vi.stubEnv("GITHUB_SHA", "");
    expect(getAppRelease("build")).toBeUndefined();
  });
});
