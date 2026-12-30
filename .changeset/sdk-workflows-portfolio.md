---
"@aomi-labs/account": minor
"@aomi-labs/client": major
---

Workflows, schedules, portfolio and prices work with a normal OAuth login.
`aomi:read` reads them, `aomi:act` changes and runs them. Portfolio and price
reads of a public address still need no login, and no longer create a guest or
start a sign-in. The edge serves workflows at `/v1/account/workflows` and
schedules at `/v1/account/schedules`; the `/api/account` names are gone.

`aomi.workflows` and `aomi.portfolio` are new. `workflows.runs.follow` and
`portfolio.refresh` are async generators that follow a run or a fresh read to
its end. `aomi.builder.projects` and `aomi.builder.drafts` manage project keys
and package drafts. A guest no longer replaces the account bearer a request
already carries.

**Breaking (client).** The loose methods are gone:

| Before                                                                     | After                                              |
| -------------------------------------------------------------------------- | -------------------------------------------------- |
| `account.listWorkflows(signal)`                                            | `workflows.list({ signal })`                       |
| `account.saveWorkflow`, `removeWorkflow`, `workflowBalance`, `runWorkflow` | `workflows.save`, `remove`, `balance`, `run`       |
| `account.getWorkflowRun(id)`, a `{ run }`                                  | `workflows.runs.get(id)`, the run or `null`        |
| `account.prepareWorkflowRun`, `streamWorkflowRun`                          | `workflows.runs.prepare`, `follow`                 |
| `account.scheduleWorkflow`                                                 | `workflows.schedules.create`                       |
| `account.listScheduled`, `listScheduledRuns`, wrapped                      | `workflows.schedules.list`, `runs`, plain arrays   |
| `account.getScheduled`, `deleteScheduled`                                  | `workflows.schedules.get`, `remove`                |
| `account.pauseScheduled(id, paused)`                                       | `workflows.schedules.pause(id)`, `resume(id)`      |
| `raw.getPortfolio`, `pollPortfolio`, `getPortfolioTokens`                  | `portfolio.get`, `poll`, `tokens`                  |
| `raw.setPortfolioTokenChoice`, `getPriceHistory`                           | `portfolio.chooseToken`, `priceHistory`            |
| `raw.getPortfolioPosition(key)`, a `{ position }`                          | `portfolio.position(key)`, or `freshPosition(key)` |

Portfolio failures are now an `AomiApiError` with `status` and `code`, and
`PortfolioPositionResponse` is gone.
