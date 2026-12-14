export const allowanceExhausted = "execution_budget_exhausted";

export function workLimitNotice(code: string | undefined) {
  switch (code) {
    case "execution_active_timeout":
      return {
        title: "Paused at the work time limit",
        detail: "Finished steps are saved.",
      };
    case allowanceExhausted:
      return {
        title: "This request reached its allowance",
        detail:
          "Finished steps are saved. Continue with a new allowance or ask for a smaller check.",
      };
    default:
      return null;
  }
}
