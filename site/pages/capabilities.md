# Capabilities

<!-- generated: do not edit this block by hand -->

Generated from `docs/migration/capability-register.md`, which is the source of
truth for this page. A capability is not promoted because a page says it is.

**What the statuses mean**, in the register's own words:

| Status       | Count | Meaning                                                                 |
| ------------ | ----- | ----------------------------------------------------------------------- |
| **real**     | 119   | implemented and exercised, with the stated qualification.               |
| **missing**  | 1     | no usable implementation exists in the target.                          |
| **deferred** | 2     | intentionally outside the launch scope pending a separate decision.     |
| **obsolete** | 6     | retained only as historical residue and not part of the target product. |

The rows to act on are `missing` (nothing usable exists yet) and `mock` (something exists but does not do the job). Today there are 1 `missing` and 0 `mock`.

The numbers above are derived. To change one, edit the file this page names as
its source, then run `pnpm site:generate`.

| Capability                                                                                                  | Status     |
| ----------------------------------------------------------------------------------------------------------- | ---------- |
| Prometheus metrics endpoint                                                                                 | `real`     |
| The install noticing its own faults                                                                         | `real`     |
| The API's request traces over OTLP (enterprise)                                                             | `real`     |
| Retry-safe create requests (`Idempotency-Key`)                                                              | `real`     |
| Reporter lifecycle ingestion                                                                                | `real`     |
| Upload adapters for .NET, BDD, Go, API and page-budget tools                                                | `real`     |
| What changed in a run, and why                                                                              | `real`     |
| The quality pulse: better, worse, steady or unknown, and why                                                | `real`     |
| Run and test persistence                                                                                    | `real`     |
| Run list, detail, quarantine, and quality gates                                                             | `real`     |
| Basic dashboard analytics                                                                                   | `real`     |
| Trends, leaderboards, and performance dashboards                                                            | `real`     |
| Live run updates over SSE                                                                                   | `real`     |
| Binary artifact storage and retrieval                                                                       | `real`     |
| Revocable installation sessions                                                                             | `real`     |
| Scoped runner credentials: enrolment, rotation, expiry and revocation                                       | `real`     |
| The `service_credentials` table                                                                             | `obsolete` |
| One shared contract authority                                                                               | `real`     |
| PostgreSQL target schema and forward migrations                                                             | `real`     |
| Durable schedules: scheduled reports and health scans                                                       | `real`     |
| Process-local automation inventory, ad-hoc jobs and generic schedules                                       | `obsolete` |
| Atomic job leases and fencing                                                                               | `real`     |
| Legacy runner enrolment and control route (`/runner/v1`)                                                    | `obsolete` |
| Independently deployable OCI runner                                                                         | `real`     |
| A container and an internal-only network per job                                                            | `real`     |
| Encrypted durable runner event spool                                                                        | `real`     |
| **Isolation** of Playwright execution (pinned image, isolated runner)                                       | `missing`  |
| JUnit producer adapter                                                                                      | `real`     |
| **Evidence** from Playwright (events, artifacts, gates)                                                     | `real`     |
| API quality domain                                                                                          | `real`     |
| Performance and load quality domain                                                                         | `real`     |
| Load and performance quality domain                                                                         | `real`     |
| Mobile quality domain                                                                                       | `deferred` |
| Mobile device matrix validation and device-cloud hub contracts                                              | `real`     |
| Accessibility quality domain: **ingestion** of axe-core results                                             | `real`     |
| Security and SARIF quality domain                                                                           | `real`     |
| Repository health grade, findings, triage and pull-request gate                                             | `real`     |
| Dashboard: whether the product is better or worse than it was, and why                                      | `real`     |
| Dashboard: pull requests worth a look                                                                       | `real`     |
| The dashboard as one self-contained HTML file                                                               | `real`     |
| SBOM inventory, VEX, licence policy and build provenance                                                    | `real`     |
| Mutation-testing results as Test effectiveness                                                              | `real`     |
| Diff coverage of a commit, and its pull-request gate                                                        | `real`     |
| A pull request's change risk, assessed per head                                                             | `real`     |
| `lupin diff-guard`: changes that weaken the tests                                                           | `real`     |
| The change-risk check run on a pull request                                                                 | `real`     |
| One branch verdict from the gate, test impact and flakiness                                                 | `real`     |
| Whether testing keeps up with the code, per repository and week                                             | `real`     |
| The SDLC phase of every change, repository and portfolio                                                    | `real`     |
| Good shape or bad shape, and how fresh, at every level                                                      | `real`     |
| Quiet hours, and one waiting report per schedule                                                            | `real`     |
| `lupin impact`: the tests a change needs first                                                              | `real`     |
| The CLI in GitLab CI, and the gate posted to a merge request                                                | `real`     |
| A GitHub App as the server's GitHub identity                                                                | `real`     |
| The briefing: what happened over a window, every line cited                                                 | `real`     |
| Optional prose for a briefing, held to its lines                                                            | `real`     |
| The verdict posted from CI, for an install with no GitHub token                                             | `real`     |
| Supply-chain and test-effectiveness scorecards per project                                                  | `real`     |
| Portfolio heatmap of every dimension and scorecard                                                          | `real`     |
| Scheduled report: DORA, AI-code and agent-quality lines and the top three actions                           | `real`     |
| DORA delivery metrics and scorecard per project and portfolio                                               | `real`     |
| Pull-request flow scorecard and stale pull requests                                                         | `real`     |
| Scheduled and on-demand GitHub sync of pull requests, commits, deployments and deploy-workflow runs         | `real`     |
| Deployments and incidents pushed from CI or a pager                                                         | `real`     |
| Pull request and issue inbox across every repository                                                        | `real`     |
| Repository health analysis with evidence for each finding                                                   | `real`     |
| Write to GitHub from the dashboard: triage, review, merge, release, branch protection                       | `real`     |
| Right-to-left text in an English, left-to-right interface                                                   | `real`     |
| GitHub webhook receiver that starts a delivery sync                                                         | `real`     |
| AI attribution of pull requests from their own signals and their commits'                                   | `real`     |
| Outcomes of AI-written change against human change, per project and portfolio                               | `real`     |
| Pull-request rules for agent-written change in the health gate                                              | `real`     |
| Eval runs uploaded from promptfoo, DeepEval, Inspect and Lupin's own shape                                  | `real`     |
| Eval regression gate on pull requests                                                                       | `real`     |
| OTLP/HTTP JSON receiver for GenAI spans                                                                     | `real`     |
| Agent runtime analytics and budgets                                                                         | `real`     |
| Agent instruction and MCP configuration scan, with the MCP server inventory                                 | `real`     |
| Built-in eval runner over the AI gateway                                                                    | `real`     |
| Failure clusters and quarantine suggestions in the insights                                                 | `real`     |
| Quarantine that gates, automatic quarantine, and per-test history                                           | `real`     |
| Live Playwright reporter with failure traces                                                                | `real`     |
| Duration-balanced CI sharding                                                                               | `real`     |
| Allure results importer                                                                                     | `real`     |
| k6 load execution and threshold adapter                                                                     | `real`     |
| ZAP scan producer: an image that runs a scan                                                                | `real`     |
| ZAP XML import                                                                                              | `real`     |
| Provider-backed chat completions                                                                            | `real`     |
| Persisted conversations, messages and tool runs                                                             | `real`     |
| AI test proposals from surviving mutants and uncovered diff lines                                           | `real`     |
| Browser/API/load/security/mobile agents (umbrella row)                                                      | `obsolete` |
| `browser.run` through the execution pipeline                                                                | `real`     |
| `api.run` through the execution pipeline                                                                    | `real`     |
| `load.run` through the execution pipeline                                                                   | `real`     |
| Dynamic Kilo and Ollama model catalog                                                                       | `real`     |
| Choosing the model Lupin uses                                                                               | `real`     |
| Model profiles and their approval                                                                           | `real`     |
| GitHub, Jira, and Slack execution                                                                           | `real`     |
| Version-encrypted vault storage                                                                             | `real`     |
| Read-only MCP server over Streamable HTTP, and a stdio proxy for editors                                    | `real`     |
| Upload CLI and the GitHub composite action                                                                  | `real`     |
| Whole-tree scan of test source and CI workflows for the anti-patterns that make a green suite untrustworthy | `real`     |
| Fingerprinted suppression policy                                                                            | `real`     |
| Product dashboard and KPIs                                                                                  | `real`     |
| Webwright, MCP, legacy automation, and admin surfaces                                                       | `obsolete` |
| Tauri desktop application                                                                                   | `obsolete` |
| Resumable source migration and reconciliation                                                               | `deferred` |
| One root governance command surface                                                                         | `real`     |
| Automated repository-boundary validation                                                                    | `real`     |
| Deployment profiles: solo, startup, team, enterprise (ADR-014)                                              | `real`     |
| Opt-in Kubernetes/Helm HA deployment profile                                                                | `real`     |
| Backup and restore of a local install                                                                       | `real`     |
| Remote access through Cloudflare Tunnel and Cloudflare Access                                               | `real`     |
| People, OIDC sign-in and per-workspace roles (team profile)                                                 | `real`     |
| Append-only, hash-chained audit trail with export and verification (enterprise)                             | `real`     |
| Enforced single sign-on with break-glass (enterprise)                                                       | `real`     |
| Member management and the admin pages for people and the audit trail (team)                                 | `real`     |
| SCIM 2.0 provisioning (enterprise)                                                                          | `real`     |
| Several workspaces per install (team)                                                                       | `real`     |
| The six-dimension Quality Index, its snapshots and its portfolio                                            | `real`     |
| The Quality Desk: suites, cases, requirements, plans, manual runs and traceability                          | `real`     |
| Saved dashboards and their widgets                                                                          | `real`     |
| Alert rules and their fired and resolved events                                                             | `real`     |
| Visual review of Playwright snapshot and diff artifacts                                                     | `real`     |
| Signed, expiring, read-only share links for one dashboard or report                                         | `real`     |
| Signed plugin and recipe catalog with OCI distribution, verification and a marketplace screen               | `real`     |
| Twenty interface locales with a language preference and right-to-left direction                             | `real`     |
| Typed SDKs (TypeScript, Python, Go, Java) with a read-from-descriptors conformance gate                     | `real`     |
| Self-hosted versus managed TCO calculator from operator inputs                                              | `real`     |

<!-- /generated -->
