import { expect, it } from "vitest";
import { readableReply } from "./reply-copy";

it("copies an answer as it reads, without placeholders or buttons", () => {
  const root = document.createElement("div");
  root.innerHTML =
    '<span data-reply-label="wallet:w_1"><i aria-hidden="true">S</i>Solo</span>' +
    '<span data-reply-label="package:aomi/kamino">Kamino</span>';
  expect(
    readableReply(
      "**1 {{asset:USDC}}** from {{wallet:w_1}} is in {{package:aomi/kamino}} on {{chain:eip155:8453}}.\n\n{{prompt:Borrow|Borrow 1 USDC}}",
      root,
    ),
  ).toBe("**1 USDC** from Solo is in Kamino on Base.");
});
