---
"@aomi-labs/client": patch
"@aomi-labs/widget": patch
---

Balance details shows one bar while networks are read, and afterwards only the networks that failed, with Retry. Opening Portfolio reads again after five minutes instead of one, and a network that can only be read in part no longer triggers a new read every time. `PortfolioChain` adds `unindexed`, and `portfolioFresh` follows the same five-minute rule. Plasma has its icon. A busy button keeps its size and color. The time a prepared transaction has left sits under its buttons, for swaps as well.
