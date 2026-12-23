# What 5.0.0 does not do yet

Each item here is a row in the findings ledger (`docs/quality/findings-ledger.json`), with an
owner and the condition that closes it. None of them is a Blocker or a Critical.

| Area             | Limitation                                                                                                                                              | Ledger |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| Connectors       | Every connector is proven against a fake built from its documentation, not yet against a real account. [Help raise one](connectors.md).                 | —      |
| AI-written code  | Attribution comes from GitHub delivery sync only. A GitLab or self-hosted repository shows attribution as unknown, never as human.                      | —      |
| Failure causes   | Causes are grouped by a deterministic error signature. There is no AI summary of a cause yet.                                                           | —      |
| Test categories  | A plain JUnit upload is recorded and counted, but the QA score places a result in a row only when it names a category (a detected or declared command). | REL-5  |
| Agent domains    | Mobile agent runs answer `501 AGENT_NOT_CONFIGURED`; security runs are covered by the recorded ZAP baseline scan.                                       | BK-2   |
| Evals            | Pooled attempts can overstate how significant an eval change is.                                                                                        | W7-22  |
| Measured quality | Four of five measured-quality clauses have no measurement yet.                                                                                          | Q-1    |
| Dashboard schema | A third of the dashboard schema is not reachable from a screen.                                                                                         | C-6    |
