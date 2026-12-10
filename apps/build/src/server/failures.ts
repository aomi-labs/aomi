import "@tanstack/react-start/server-only";

import {
  setAccountDiagnosticObserver,
  setAccountInternalFailureObserver,
} from "@aomi-labs/account/observability";
import { createFailurePipeline } from "@aomi-labs/observability";

export const buildFailures = createFailurePipeline("build");

setAccountInternalFailureObserver(({ kind, error }) => {
  buildFailures.handle({
    source: "local",
    error,
    context: { routeFamily: "/api/account", operation: kind },
  });
});
setAccountDiagnosticObserver(({ kind, attributes, context, response }) => {
  buildFailures.handle({
    source: "expected",
    response,
    context,
    localDiagnostic: { kind, attributes },
  });
});
