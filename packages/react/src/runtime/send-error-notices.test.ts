import { describe, expect, it } from "vitest";
import { AgentApiError, GuestSignInError } from "@aomi-labs/client";
import { describeSendFailure } from "./send-error-notices";

const apiError = (status: number, code: string) =>
  new AgentApiError(status, code, `${code} from server`, false);

describe("send failure notices", () => {
  it("asks the visitor to sign in when a new widget guest is refused", () => {
    expect(
      describeSendFailure(apiError(401, "guest_chat_denied"), false).notice,
    ).toMatchObject({
      title: "Sign in to chat with this agent",
      duration: Infinity,
    });
  });
  it("distinguishes an exhausted guest from a temporary rate limit", () => {
    expect(
      describeSendFailure(apiError(429, "guest_allowance_exhausted"), false)
        .notice,
    ).toMatchObject({
      kind: "payment_required",
      guestAllowanceExhausted: true,
    });
    expect(
      describeSendFailure(apiError(429, "rate_limited"), false).notice.kind,
    ).toBeUndefined();
  });
  it("keeps a send rate-limit refusal visible without suggesting acceptance", () => {
    expect(
      describeSendFailure(apiError(429, "rate_limited"), false).notice,
    ).toMatchObject({
      title: "Too many requests",
      message: expect.stringMatching(/not sent.*rate limiting/),
      duration: Infinity,
    });
  });
  it("keeps saying that another open question held the message back", () => {
    expect(
      describeSendFailure(apiError(409, "session_busy"), false).notice,
    ).toMatchObject({
      message: expect.stringMatching(
        /not sent.*another question is still open/,
      ),
      duration: Infinity,
    });
  });
  it("explains a thread that belongs to another agent", () => {
    const failure = describeSendFailure(
      apiError(409, "thread_agent_mismatch"),
      false,
    );
    expect(failure.notice).toMatchObject({
      type: "error",
      title: "Different agent",
      message: expect.stringMatching(/different agent.*new conversation/),
    });
    expect(failure.forgetThread).toBeFalsy();
  });
  it.each([
    [
      403,
      "origin_not_allowed",
      "Agent unavailable on this site",
      /allowed origins/,
    ],
    [404, "agent_not_found", "Agent not found", /doesn't exist/],
    [409, "agent_inactive", "Agent not active", /isn't active yet/],
    [
      401,
      "agent_key_required",
      "Agent key required",
      /private.*Agent key.*builder/,
    ],
    [
      403,
      "agent_key_not_scoped",
      "Agent key not valid for this Agent",
      /doesn't grant access/,
    ],
  ])(
    "explains %s %s and keeps the chat pinned",
    (status, code, title, message) => {
      const failure = describeSendFailure(apiError(status, code), false);
      expect(failure.notice).toEqual({
        type: "error",
        title,
        message: expect.stringMatching(message),
        duration: Infinity,
      });
      expect(failure.forgetThread).toBeFalsy();
    },
  );

  it.each([
    [apiError(404, "session_not_found"), false, "Chat not found", true],
    [apiError(409, "execution_conflict"), false, "Account busy", undefined],
    [new Error("socket closed"), true, "Unable to confirm message", undefined],
    [
      new Error("fetch adapter HTTP 429"),
      true,
      "Unable to confirm message",
      undefined,
    ],
    [
      apiError(429, "request_in_flight"),
      true,
      "Unable to confirm message",
      undefined,
    ],
    [apiError(400, "invalid_request"), false, "Message not sent", undefined],
  ] as const)(
    "names %s (start uncertain: %s) as %s",
    (error, startUncertain, title, forgetThread) => {
      const failure = describeSendFailure(error, startUncertain);
      expect(failure.notice.title).toBe(title);
      expect(failure.forgetThread).toBe(forgetThread);
    },
  );

  it("shows the server message for other failures", () => {
    expect(
      describeSendFailure(apiError(400, "invalid_request"), false).notice
        .message,
    ).toBe("invalid_request from server");
  });

  it("routes running out of funds to the payment modal", () => {
    expect(
      describeSendFailure(apiError(402, "payment_required"), false).notice,
    ).toEqual({
      type: "error",
      kind: "payment_required",
      title: "You're out of funds",
    });
  });

  it("does not ask the user to pay when the Agent's builder is in debt", () => {
    const { notice } = describeSendFailure(
      apiError(402, "builder_debt"),
      false,
    );
    expect(notice.kind).toBeUndefined();
    expect(notice).toMatchObject({
      type: "error",
      title: "Agent paused",
      message: expect.stringMatching(
        /temporarily unavailable because its builder needs to add funds/,
      ),
    });
  });

  it.each([
    [
      "model_not_sponsored",
      "Model not available",
      /Your own balance isn’t affected/,
    ],
    [
      "sponsorship_unavailable",
      "Agent unavailable",
      // The live release may have moved to person-pays since.
      /wasn’t charged for this attempt.*Check who pays.*before you send again/,
    ],
  ])(
    "blames the builder's sponsorship, not the user, for %s",
    (code, title, balance) => {
      // 403 is what the API sends; 402 must not open the payment modal either.
      for (const status of [403, 402])
        for (const directAgent of [true, false]) {
          const { notice } = describeSendFailure(
            apiError(status, code),
            false,
            directAgent,
          );
          expect(notice.kind).toBeUndefined();
          expect(notice.title).toBe(title);
          expect(notice.message).toMatch(balance);
        }
    },
  );

  it("names a guest sign-in rate limit with the server's wait", () => {
    const limited = (retryAfter?: string) =>
      new GuestSignInError(
        new Response(null, {
          status: 429,
          headers: retryAfter ? { "retry-after": retryAfter } : {},
        }),
        "Aomi guest sign-in failed with HTTP 429",
      );
    expect(describeSendFailure(limited("30"), false).notice).toEqual({
      type: "error",
      title: "Too many requests",
      message: expect.stringMatching(/again in 30 seconds\.$/),
      // Stays up: the composer keeps the draft and shows nothing else.
      duration: Infinity,
    });
    expect(describeSendFailure(limited("3600"), false).notice.message).toMatch(
      /again in about 60 minutes\.$/,
    );
    expect(describeSendFailure(limited(), false).notice.message).toMatch(
      /again in a little while\.$/,
    );
  });

  it("preserves the server's reason for other agent refusals", () => {
    expect(
      describeSendFailure(apiError(403, "agent_signed_in"), false, true).notice,
    ).toMatchObject({
      message: "agent_signed_in from server",
      duration: Infinity,
    });
  });

  it("explains a generic refusal for a named agent", () => {
    const refused = apiError(403, "forbidden");
    expect(describeSendFailure(refused, false, true).notice).toMatchObject({
      title: "Agent not available",
      message: expect.stringMatching(/publisher\/name.*access/),
    });
    expect(describeSendFailure(refused, false).notice.title).toBe(
      "Message not sent",
    );
  });
});
