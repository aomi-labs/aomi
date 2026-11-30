import { beforeEach, describe, expect, it } from "vitest";

import { readPlatform, writePlatform } from "./platform";

describe("platform storage", () => {
  beforeEach(() => window.localStorage.clear());

  it("round-trips a selection and clears it", () => {
    expect(readPlatform()).toBeNull();
    writePlatform("  somm.finance  ");
    expect(readPlatform()).toBe("somm.finance");
    writePlatform(null);
    expect(readPlatform()).toBeNull();
  });

  it("treats a blank selection as none", () => {
    writePlatform("   ");
    expect(readPlatform()).toBeNull();
  });
});
