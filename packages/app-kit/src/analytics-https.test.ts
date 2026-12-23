// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://aomi.chat/" }
import { act, renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { useCookieConsent } from "./analytics";

it("locks the consent cookie to this host on HTTPS", () => {
  const written = vi.spyOn(document, "cookie", "set");
  const { result } = renderHook(() => useCookieConsent());
  act(() => result.current.acceptCookies());
  const cookie = written.mock.calls.at(-1)![0];
  expect(cookie).toMatch(/^__Host-aomi-analytics-consent=accepted; Path=\/; /);
  expect(cookie).toMatch(/; Secure$/);
  expect(cookie).not.toContain("Domain");
  act(() => result.current.declineCookies());
  expect(written.mock.calls.at(-1)![0]).toContain(
    "__Host-aomi-analytics-consent=; Path=/; Max-Age=0; ",
  );
});
