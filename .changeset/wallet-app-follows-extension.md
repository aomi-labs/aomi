---
"@aomi-labs/client": patch
"@aomi-labs/account": patch
"@aomi-labs/widget": patch
---

A linked self-custody wallet's saved app follows the extension it signs with: `AccountGraphTransport.updateWallet` accepts `walletApp`, and the widget saves it when the active wallet signs through a different app. Guests no longer see Scheduled or Portfolio in the sidebar.
