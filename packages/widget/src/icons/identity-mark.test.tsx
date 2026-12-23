import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { IdentityMark } from "./identity-mark";

const draw = (id: string, kind: "agent" | "package") =>
  renderToStaticMarkup(<IdentityMark id={id} kind={kind} />);

describe("IdentityMark", () => {
  it("draws one id the same way every time, whatever its case", () => {
    expect(draw("aomi/swap", "package")).toBe(draw("Aomi/Swap", "package"));
  });

  it("tells most ids apart", () => {
    for (const kind of ["agent", "package"] as const) {
      const marks = new Set(
        Array.from({ length: 40 }, (_, index) => draw(`sample/app-${index}`, kind)),
      );
      expect(marks.size).toBeGreaterThan(32);
    }
  });
});
