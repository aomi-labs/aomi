export { createAuth, handleWalletAuthRequest, type Auth } from "./auth";
export {
  setBetterAuthFailureObserver,
  type BetterAuthFailure,
  type ObserveBetterAuthFailure,
} from "./failure-observer";
export {
  AOMI_CANONICAL_USER_CLAIM,
  AOMI_OAUTH_BASE_PATH,
  AOMI_PRINCIPAL_CLASS_CLAIM,
  AOMI_SCOPES,
  ACCOUNT_SCOPES,
  MCP_CLIENT_REGISTRATION_SCOPES,
  OFFLINE_ACCESS_SCOPE,
  SCOPE_LADDER,
  aomiOAuthResourcePolicies,
  acceptsAomiApiToken,
  aomiOAuthResourcePolicy,
  aomiOAuthResources,
  agentMcpName,
  agentMcpResource,
  guestScopesForAomiResource,
  narrowScopesForAomiResource,
  validateAomiResourceScopes,
  type AomiOAuthResourceKind,
  type AomiOAuthResourcePolicy,
} from "./oauth-policy";
export { readAccountAuthEnv, type AccountAuthEnv } from "./env";
export {
  listManagedWidgetOrigins,
  readManagedOAuthClient,
  type ManagedOAuthClient,
} from "./managed-clients";
export {
  BETTER_AUTH_OAUTH_PROVIDER_VERSION,
  hashOAuthClientId,
  oauthRedirectFailureDiagnostics,
  type OAuthRedirectFailureDiagnostics,
} from "./oauth-redirect-diagnostics";
export { verifySiweMessage } from "./siwe";
export {
  SIWS_CLUSTERS,
  SIWS_DEFAULT_CLUSTER,
  aomiSiwsPlugin,
  parseSiwsMessage,
  siwsIdentitySubject,
  validSolanaAddress,
  verifySiwsMessage,
  type SiwsCluster,
  type SiwsIntent,
} from "./siws";
export { aomiWidgetOAuthBootstrapPlugin } from "./widget-bootstrap-plugin";

export { bindAomiPublicClientResource } from "./client-resource-binding";
