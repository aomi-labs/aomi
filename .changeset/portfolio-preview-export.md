---
"@aomi-labs/widget": patch
---

Export `PortfolioPage`, `StaticPortfolioProvider`, and `PortfolioContextValue`
from `@aomi-labs/widget/host-composition` so first-party hosts can render the
production Portfolio page in isolated fixture previews.

Allow hosts to supply optional read-only position detail panels.
