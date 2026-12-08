---
"@aomi-labs/client": patch
"@aomi-labs/account": patch
---

An OAuth client holding `aomi:act` can create agent wallets
(`aomi.account.wallets.createAgentWallet`) and rename or archive them
(`updateAgentWallet`). Pause, resume, restore and withdraw stay with the owner's
portal session. `aomi.agent.thread(id, { wallet })` starts a new thread on an
agent wallet's keys, and `aomi.account.wallets.use(wallet, { thread })` now
takes an agent wallet and moves the thread onto all of its keys in one switch,
all or none (needs a backend with `agent_wallet_id` on `PUT /api/thread/wallet`).
The SDK now asks for `aomi:act` on agent-wallet create, rename and archive.
