export const allowanceExhausted = "execution_budget_exhausted";

export function workLimitNotice(code: string | undefined) {
  switch (code) {
    case "execution_interrupted":
      return {
        title: "Work interrupted",
        detail: "Check the last completed step before continuing.",
      };
    case "execution_deadline_expired":
      // A receipt may need review before asking for the next step.
      return { title: "Time limit reached", offerContinue: false };
    case "execution_active_timeout":
      return {
        title: "Paused at the work time limit",
        detail: "Finished steps are saved.",
      };
    case "execution_credits_insufficient":
      return { billing: "credits" as const };
    case "execution_credits_held":
      return {
        billing: "held" as const,
        detail: "Credits are reserved for work in progress. Try again shortly.",
      };
    case allowanceExhausted:
      return {
        billing: "limit" as const,
        detail:
          "This request reached its spending limit. Finished steps are saved.",
      };
    default:
      return null;
  }
}
