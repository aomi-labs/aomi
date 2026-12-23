---
"@aomi-labs/smither": patch
---

When discovery cannot find a usable OpenAPI spec, a default build continues: the curate agent writes the package from the API's docs instead of the run failing at code generation. A failed `--openapi-url` or lookup error still fails.
