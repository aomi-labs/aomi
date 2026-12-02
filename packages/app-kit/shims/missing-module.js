// Stands in for an optional package that is not installed. Importing it fails
// the same way a missing package does, so the caller's fallback runs (Para's
// SDK imports its smart-account add-ons, `@getpara/aa-*`, inside try/catch).
throw new Error("This optional package is not installed.");
