---
"@aomi-labs/smither": patch
---

When no searched source has an OpenAPI spec, a default build continues: the codegen step records `skipped` and the curate agent writes the package from the API's docs. A failed `--openapi-url` or lookup still fails. This needs an `aomi-openapi` that exits with 3 for a spec it did not find; with an older one the build fails as before.
