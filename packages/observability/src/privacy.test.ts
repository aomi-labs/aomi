import { describe, expect, it } from "vitest";

import { normalizeRequestPath } from "./privacy";

describe("normalizeRequestPath", () => {
  it("removes query values, fragments, identifiers, and unknown segments", () => {
    expect(
      normalizeRequestPath(
        "https://portal.aomi.dev/api/threads/89d96b41-cafb-4d6e-8516-70db2780f4a1?token=secret#prompt",
      ),
    ).toBe("/api/threads/:param");
    expect(normalizeRequestPath("/api/build/auth/[...all]")).toBe(
      "/api/build/auth/:catchall",
    );
    expect(normalizeRequestPath("/api/build/auth/:catchall")).toBe(
      "/api/build/auth/:catchall",
    );
  });
});

describe("Telegram link codes", () => {
  const code = "Ab0_-".repeat(8) + "xyz";

  it("keeps the route and drops the one-time code", () => {
    expect(
      normalizeRequestPath(
        `https://portal.aomi.dev/link/telegram?code=${code}`,
      ),
    ).toBe("/link/telegram");
    for (const action of ["preview", "confirm", "cancel"])
      expect(normalizeRequestPath(`/v1/account/link/telegram/${action}`)).toBe(
        `/v1/account/link/telegram/${action}`,
      );
  });
});
