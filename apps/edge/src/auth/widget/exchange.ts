import {
  getWidgetProvider,
  widgetCredentialWireSchema,
  type VerifiedProviderIdentity,
  type WidgetProviderDescriptor,
} from "@aomi-labs/account/providers";
import { WidgetAuthError } from "@aomi-labs/account/widget-auth";

/** Exchange and explicit account linking require the same selected login.
 * Only the verified token proves identity. The selection can veto stale results.
 */
export async function verifyWidgetProviderCredential(body: unknown): Promise<{
  descriptor: WidgetProviderDescriptor;
  identity: VerifiedProviderIdentity;
}> {
  const wire = widgetCredentialWireSchema.safeParse(body);
  if (!wire.success) throw new WidgetAuthError("invalid_request", 400);
  const descriptor = getWidgetProvider(wire.data.provider);
  if (!descriptor || descriptor.id !== wire.data.provider)
    throw new WidgetAuthError("unknown_provider", 400);
  if (!descriptor.policy.widgetEnabled) {
    throw new WidgetAuthError("provider_not_enabled", 400);
  }
  const identity = await descriptor.verifyWidgetCredential({
    environment: wire.data.environment,
    providerToken: wire.data.provider_token,
  });
  if (
    identity.provider !== descriptor.id ||
    wire.data.expected_subject !== identity.subject ||
    wire.data.instance_id !== identity.tenantId ||
    !descriptor.acceptsIdentity(identity)
  )
    throw new WidgetAuthError("invalid_provider_credential", 401);
  return { descriptor, identity };
}
