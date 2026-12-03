---
name: aomi
description: Turn an onchain intent into simulated, priced transactions on EVM chains and Solana, then hand them to a person to review, buy the unsigned bytes with x402 and sign them yourself, or let Aomi sign within an account's wallet rules.
source: https://aomi.dev/skill.md
---

# Aomi

Aomi turns what you want done onchain into transactions. It runs on EVM chains and Solana.
You describe the work as a short program over Aomi's tool catalog. Aomi simulates it and
stores each resulting transaction bundle as a **Build**, then shows you a preview: what
each transaction does, what it costs and whether wallet rules allow it. Running is free.
You pay only when a Build's transactions leave Aomi.

Two ways in, same steps and same reply shapes:

- MCP: `https://mcp.aomi.dev/`. OAuth is optional for searching, running, reading and retrieving.
- HTTP: `https://api.aomi.dev`. Staging is `https://api-staging.aomi.dev`.

## The three steps

1. **Search.** Find the tools and packages you need, and read the program guide (`dsl`).
2. **Run.** Send a program. You get back Build previews and a `cap`, but no transaction bytes yet.
3. **Finish.** Pick one way to get the transactions:
   - **Hand off to a person.** Give them the Build's `review_url`
     (`https://aomi.dev/b/<bld_id>#<cap>`). They review, pay and sign in the browser.
   - **Retrieve and sign yourself.** Call `retrieve` and pay the Build's price with x402
     (USDC). You get the unsigned transactions back. You sign them and broadcast them.
   - **Commit with an account.** With an OAuth token holding `aomi:execute`, `commit` pays from
     the account's credits. Aomi's custody wallet signs within the wallet's rules and broadcasts.

## HTTP

### Search

```http
GET /v1/catalog?q=swap
GET /v1/catalog/{publisher}/{name}
GET /v1/catalog/dsl
```

### Run (public and free; anonymous callers are rate-limited)

```http
POST /v1/run
Content-Type: application/json

{
  "program": "q=$(khalani_quote from=USDC to=ETH amount=1000)\nkhalani_swap quote_id=$q.quote_id min_out=$q.amount_out",
  "sender": "0xYourAddress",
  "client_request_id": "run-7f3c"
}
```

The program language is a small bash-like subset. `GET /v1/catalog/dsl` explains it, and the
catalog gives the tool names. The reply has this shape:

```json
{
  "value": "…",
  "builds": [{
    "id": "bld_3f9a…",
    "chain": "evm:8453",
    "digest": "<64 hex>",
    "state": "ready",
    "expires_at": 1767225600,
    "txs": [{ "summary": "Swap 1000 USDC → ETH", "effects": ["…"], "fees": ["…"] }],
    "price": { "asset": "USDC", "amount_atomic": "12000", "unit": "gas", "quantity": "…", "rate": "…" },
    "policy": null,
    "review_url": "https://aomi.dev/b/bld_3f9a…#cap_…"
  }],
  "cap": "cap_…",
  "next": [{ "method": "POST /v1/builds/bld_3f9a…/retrieve", "why": "…" }]
}
```

`cap` stands in for an account on this run's Builds. Keep it secret: anyone holding it can
read and buy them.

### Read a Build

```http
GET /v1/builds/bld_3f9a…?wait_ms=20000
Authorization: Bearer cap_…
```

### Retrieve (pay with x402, then sign yourself)

```http
POST /v1/builds/bld_3f9a…/retrieve
Authorization: Bearer cap_…
Content-Type: application/json

{ "digest": "<the preview's digest>", "client_request_id": "buy-7f3c" }
```

1. The first call answers `402` with a `PAYMENT-REQUIRED` header, an x402 v2 challenge in USDC.
2. Sign the payment, then repeat the same request with a `PAYMENT-SIGNATURE` header.
3. The reply is `200 { "txs": [unsigned…], "receipt": … }` with a `PAYMENT-RESPONSE` header.

Each Build is charged once for each `(id, digest)` pair. Paying again returns the same result
at no charge. With an account token instead of a cap, the price comes out of the account's credits
unless you send `PAYMENT-SIGNATURE`.

### Commit (account only)

```http
POST /v1/builds/bld_3f9a…/commit
Authorization: Bearer <account token with aomi:execute>
Content-Type: application/json

{ "digest": "<the preview's digest>", "wallet": "wal_…", "client_request_id": "commit-7f3c" }
```

## MCP

Server: `https://mcp.aomi.dev/`. Eight tools:

| tool | needs | what it does |
|---|---|---|
| `aomi_search` | nothing | Searches the catalog. `id` takes `publisher/name`, `publisher/name/tool` or `dsl` |
| `aomi_run` | nothing | Runs a program and returns `{ value, builds, cap, next }`. Free |
| `aomi_read` | `aomi:read`, or `cap` | Reads one Build (`bld_…`) or session (`ses_…`), or lists `builds` or `sessions` |
| `aomi_wallet` | `aomi:read` | Shows wallets, balances, credits, the budget left, and rules with their usage |
| `aomi_wallet_set` | `aomi:act` | Sets the default wallet, pauses, changes limits and allows. Tightening applies at once. Loosening returns an `approve_url` |
| `aomi_chat` | `aomi:act` | Talks to a hosted agent. It only proposes `bld_` ids |
| `aomi_retrieve` | `aomi:act`, or `cap` | Pays for a Build and returns `{ txs, receipt }` |
| `aomi_commit` | `aomi:execute` | Pays for a Build, has custody sign it within the wallet's rules, and broadcasts it |

Each scope includes the ones below it: `aomi:read` < `aomi:act` < `aomi:execute`. Without a
token, call `aomi_read` and `aomi_retrieve` with the `cap` argument. Pay for `aomi_retrieve`
with x402 by putting the proof in `_meta["x402/payment"]`. The challenge arrives in the result's
`_meta["x402/payment-required"]`.

## Rules for every reply

- **Follow `next`.** A successful reply lists the useful next calls as `next: [{ tool | method, args?, why }]`.
- **Errors** look like `{ code, reason, fix, retryable, next }`. Apply `fix`. Retry only when `retryable` is true.
  On MCP an error is a tool result with `isError: true` and the same `structuredContent`.
- **`payment_required`**: the error's `next` holds the `review_url`, a `topup_url` (accounts only)
  and the x402 challenge. Pay, or hand the `review_url` to a person.
- **`wait_ms`** long-polls. The default is 20000 and the maximum is 25000. Poll again while `state` has not changed.
- **Writes are idempotent.** Send a fresh `client_request_id` for each write and reuse it on retries.
  Always send the `digest` from the preview you saw. A changed Build will not match it.
- Simulation is not a guarantee. Check `effects`, `fees` and `policy` before you pay or sign.
