const walletPath = (id: string) =>
  `/v1/account/wallets/${encodeURIComponent(id)}/rules`;

/** Every REST path of the rules client. */
export const rulePaths = {
  wallet: walletPath,
  preview: (id: string) => `${walletPath(id)}/preview`,
  propose: (id: string) => `${walletPath(id)}/propose`,
  changes: (id: string) => `${walletPath(id)}/changes`,
  catalog: "/v1/account/rules/catalog",
  change: (id: string) => `/v1/account/rule-changes/${encodeURIComponent(id)}`,
} as const;

/** The Portal page of a rule change. */
export const ruleChangePath = (id: string) =>
  `/rules/${encodeURIComponent(id)}`;
