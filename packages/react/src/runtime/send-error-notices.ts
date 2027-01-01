import {
  AgentApiError,
  isAomiError,
  type AgentAccessErrorCode,
} from "@aomi-labs/client";
import type { NotificationData } from "../contexts/notification-context";
import { getHttpStatus } from "./http-status";

/**
 * Copy for Agent access failures. These say nothing about the conversation, so
 * the persisted thread stays pinned; changing the Agent or its key fixes them.
 */
const AGENT_ACCESS_NOTICES: Record<
  AgentAccessErrorCode,
  { title: string; message: string }
> = {
  agent_not_found: {
    title: "Agent not found",
    message:
      "This Agent doesn't exist or is no longer available. Check the publisher/name configured for this chat.",
  },
  origin_not_allowed: {
    title: "Agent unavailable on this site",
    message:
      "This agent’s owner needs to add this site to its allowed origins before you can chat here.",
  },
  agent_inactive: {
    title: "Agent not active",
    message:
      "This Agent isn't active yet. Its owner needs to deploy and activate it before it can answer messages.",
  },
  agent_key_required: {
    title: "Agent key required",
    message:
      "This Agent is private — it needs an Agent key. Enter the key its builder shared with you, then send your message again.",
  },
  agent_key_not_scoped: {
    title: "Agent key not valid for this Agent",
    message:
      "The configured Agent key doesn't grant access to this Agent. Its builder may have regenerated it; ask them for the current key.",
  },
};

export type SendFailure = {
  notice: NotificationData;
  /** The chat is gone for this user; stop reopening it on load. */
  forgetThread?: boolean;
};

/**
 * What to tell the user when a message could not be sent. `directAgent` says
 * the chat names one Agent, so a refusal there is about that Agent.
 */
export function describeSendFailure(
  error: unknown,
  startUncertain: boolean,
  directAgent = false,
): SendFailure {
  const apiError = error instanceof AgentApiError ? error : undefined;
  const status = getHttpStatus(error);
  // The builder owes, not the user: topping up the user's own balance
  // wouldn't help, so this must not open the payment modal.
  if (isAomiError(error, "builder_debt"))
    return {
      notice: {
        type: "error",
        title: "Agent paused",
        message:
          "This Agent is temporarily unavailable because its builder needs to add funds. Your own balance isn't affected.",
      },
    };
  // The builder pays for this Agent's models and no key covers this one.
  // Like debt, that is the builder's to fix, never the user's balance.
  if (isAomiError(error, "model_not_sponsored"))
    return {
      notice: {
        type: "error",
        title: "Model not available",
        message:
          "This Agent’s builder pays for its models but hasn’t set up this one. Choose another model or contact the builder. Your own balance isn’t affected.",
      },
    };
  if (isAomiError(error, "sponsorship_unavailable"))
    return {
      notice: {
        type: "error",
        title: "Agent unavailable",
        message:
          "The model access this Agent’s builder pays for is no longer available. Your own balance wasn’t charged for this attempt. Check who pays for this Agent before you send again, because a new message could use your balance.",
      },
    };
  if (isAomiError(error, "guest_allowance_exhausted"))
    return {
      notice: {
        type: "error",
        kind: "payment_required",
        guestAllowanceExhausted: true,
        title: "Guest allowance used up",
      },
    };
  if (isAomiError(error, "guest_chat_denied"))
    return {
      notice: {
        type: "error",
        title: "Sign in to chat with this agent",
        message: "Your message was not sent. Sign in, then send it again.",
        duration: Infinity,
      },
    };
  // Too many guest sign-ins from this network; the message was never sent.
  if (isAomiError(error, "guest_rate_limited")) {
    const seconds = (error as { retryAfterSeconds?: number }).retryAfterSeconds;
    const wait =
      seconds === undefined
        ? "in a little while"
        : seconds < 120
          ? `in ${Math.max(1, seconds)} seconds`
          : `in about ${Math.ceil(seconds / 60)} minutes`;
    return {
      notice: {
        type: "error",
        title: "Too many requests",
        message: `Too many guest sessions were started from your network. Send your message again ${wait}.`,
        // Nothing else on the page shows the message was not sent, so the
        // notice stays until the user dismisses it.
        duration: Infinity,
      },
    };
  }
  if (status === 429 && !startUncertain)
    return {
      notice: {
        type: "error",
        title: "Too many requests",
        message:
          "Your message was not sent because of rate limiting. Try again shortly.",
        duration: Infinity,
      },
    };
  // Only the user's own credit exhaustion opens the payment modal, whose
  // copy is its own; `kind` routes it. A code-less 402 is the same refusal
  // from an older server.
  if (status === 402) {
    const code = isAomiError(error) ? error.code : undefined;
    if (!code || code === "payment_required")
      return {
        notice: {
          type: "error",
          kind: "payment_required",
          title: "You're out of funds",
        },
      };
    return {
      notice: {
        type: "error",
        title: "Agent unavailable",
        message:
          "This Agent can't answer messages right now. Your own balance isn't affected.",
      },
    };
  }
  // The thread belongs to another agent; never retried with a different one.
  if (apiError?.code === "thread_agent_mismatch")
    return {
      notice: {
        type: "error",
        title: "Different agent",
        message:
          "This conversation belongs to a different agent, so it can't continue here. Start a new conversation to talk to this one.",
      },
    };
  if (apiError?.agentAccessCode)
    return {
      notice: {
        type: "error",
        ...AGENT_ACCESS_NOTICES[apiError.agentAccessCode],
        duration: Infinity,
      },
    };
  if (apiError?.code === "agent_loading")
    return {
      notice: {
        type: "error",
        title: "Agent starting",
        message:
          "This Agent is still loading on the server. Send your message again in a few seconds.",
      },
    };
  // Other agent policy refusals carry the backend's reason (e.g. sign-in required).
  if (
    apiError?.code.startsWith("agent_") &&
    apiError.code !== "agent_request_failed"
  )
    return {
      notice: {
        type: "error",
        title: "Agent unavailable",
        message: apiError.message,
        duration: Infinity,
      },
    };
  // An older server may return a generic refusal for a named agent.
  if (
    directAgent &&
    apiError &&
    (status === 403 ||
      (status === 404 && apiError.code !== "session_not_found"))
  )
    return {
      notice: {
        type: "error",
        title: "Agent not available",
        message:
          "Check the publisher/name configured for this chat and whether you have access.",
        duration: Infinity,
      },
    };
  if (apiError?.code === "session_not_found")
    return {
      forgetThread: true,
      notice: {
        type: "error",
        title: "Chat not found",
        message:
          "This conversation is no longer accessible. Start a new chat and send your message again.",
      },
    };
  if (apiError?.code === "session_busy")
    return {
      notice: {
        type: "error",
        title: "Message not sent",
        message:
          "Your message was not sent because another question is still open. Answer or stop that one first.",
        duration: Infinity,
      },
    };
  if (apiError?.code === "execution_conflict")
    return {
      notice: {
        type: "error",
        title: "Account busy",
        message:
          "Another operation is still running. Your message is in the composer; send it when that operation finishes.",
      },
    };
  if (startUncertain)
    return {
      notice: {
        type: "error",
        title: "Unable to confirm message",
        message: `${error instanceof Error ? error.message : "The start response was unavailable"}. The request may have been accepted. Use Stop to check and stop it.`,
      },
    };
  return {
    notice: {
      type: "error",
      title: "Message not sent",
      message:
        error instanceof Error && error.message
          ? error.message
          : "Something went wrong sending your message. Please try again.",
    },
  };
}
