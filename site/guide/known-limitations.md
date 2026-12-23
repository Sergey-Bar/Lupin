# What 7.0.0 does not do yet

Each item here is a row in the findings ledger (`docs/quality/findings-ledger.json`), with an
owner and the condition that closes it, or a gap in the
[verification ledger](https://github.com/Sergey-Bar/Lupin/blob/main/docs/operations/verification-ledger.md).
None of them is a Blocker or a Critical.

| Area                | Limitation                                                                                                                                                                    | Ledger                |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- |
| Live integrations   | Connectors, GitHub/GitLab delivery, model providers and identity providers are tested against fakes or in-process providers; no live-account run is recorded.                 | —                     |
| Identity            | OIDC, SAML and SCIM ran against in-process providers only; no real Entra, Okta or Cloudflare Access account is recorded.                                                      | —                     |
| Release install     | The release workflow installs the bundle on Linux amd64; a Windows or macOS install against real Docker is not recorded (the start scripts are tested against a fake docker). | —                     |
| AI-written code     | Attribution comes from GitHub delivery sync only. A GitLab or self-hosted repository shows attribution as unknown, never as human.                                            | —                     |
| Failure causes      | Causes are grouped by a deterministic error signature. There is no AI summary of a cause yet.                                                                                 | —                     |
| Agent domains       | Mobile agent runs answer `501 AGENT_NOT_CONFIGURED`; `security.scan` runs the recorded ZAP baseline, while `security.run` and `security.generate` stay `501`.                 | BK-2                  |
| Evals               | Pooled attempts can overstate how significant an eval change is.                                                                                                              | W7-22                 |
| Measured quality    | Complexity is ratcheted at 12 rather than 10; API mutation baseline and some static-mutant coverage remain open.                                                              | Q-1, MNT-205, MNT-216 |
| Dashboard schema    | `test_failure_correlations` has a reader and no writer; `saml_config` has test-only access.                                                                                   | C-6                   |
| Upgrade and restore | The N-1 upgrade and backup/restore drills have harnesses but no recorded run yet.                                                                                             | SCALE-2, SCALE-3      |
| Supply chain        | `picomatch` (GHSA-fc5q-39xc-vjpf) has no patched release yet; the advisory is exempted with a review date.                                                                    | REL-6                 |
| Kubernetes / HA     | The Helm chart is linted and rendered in CI; no live cluster or multi-region DR drill is recorded.                                                                            | —                     |
