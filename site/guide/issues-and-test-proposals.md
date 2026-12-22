---
title: Issues and test proposals
description: How Lupin files a Jira or GitHub issue from a health finding or a failure cluster, and how it asks the configured model to propose a new test for a surviving mutant or uncovered lines — without ever changing your repository.
outline: deep
---

# Issues and test proposals

Two ways to hand work to a person from what Lupin already measured:

- **An issue** — from one [health finding](repository-health.md), or from one failure cluster on
  the insights page, in Jira or in the project's own GitHub repository.
- **A test proposal** — a new test file the configured model writes for a surviving mutant or a
  commit's uncovered changed lines. It is a patch you read; Lupin never applies it.

## Issue tracker setup

A project's Jira tracker is one admin request. The token is sealed in the vault on arrival
(`VAULT_SECRET` must be set) and no response ever returns it:

```bash
curl -X PUT "$LUPIN/api/v1/projects/$PROJECT/issue-tracker" \
  -H "authorization: Bearer $ADMIN_TOKEN" -H 'content-type: application/json' \
  -d '{"baseUrl":"https://acme.atlassian.net","projectKey":"ACME","issueType":"Bug","token":"…"}'
```

- `baseUrl` must be `https` with no credentials in it: every request to it carries the token.
- `projectKey` is Jira's key (`ACME`); `issueType` defaults to `Bug`.
- Omit `token` on a later change of key or type and the sealed one is kept. A `baseUrl` on
  another origin (scheme, host or port) needs the token again — `400` otherwise — so the stored
  token is never sent to a host it was not given for.
- `GET` (viewer) answers `hasCredential`; `DELETE` (admin) removes the tracker and its token.
  Issues already created stay linked.

**GitHub needs no setup.** A project whose repository is on github.com files issues there with
the project's own git token, labelled `lupin`.

## Creating an issue

An operator names the target — Lupin never picks one:

```bash
# From a finding
curl -X POST "$LUPIN/api/v1/projects/$PROJECT/health/findings/$FINDING/issue" \
  -H "authorization: Bearer $OPERATOR_TOKEN" -H 'content-type: application/json' \
  -d '{"target":"jira"}'

# From a failure cluster, as the insights page shows it
curl -X POST "$LUPIN/api/v1/dashboard/failure-clusters/issue" \
  -H "authorization: Bearer $OPERATOR_TOKEN" -H 'content-type: application/json' \
  -d '{"projectId":"…","target":"github","signature":"…","sampleMessage":"…","tests":["…"],"count":12,"runs":4}'
```

The issue carries the finding (rule, severity, location, branch) or the cluster (signature,
sample message, the first `20` failing tests, counts) and a link back to the project's dashboard.

**Asking twice is safe.** The first request answers `201` with the issue key and URL; every later
one answers `200` with the same issue and calls the tracker no more. A request made while another
is still creating the issue answers `409`. A refusal the tracker said it did nothing for (a rate
limit) is repeated; a `5xx` is not, because the issue may exist already — the request fails, and
asking again is your decision. A request that died mid-create leaves a claim that blocks the
source for ten minutes; after that exactly one request takes it over (a compare-and-swap on the
stale claim, so two that race cannot both open an issue). A tracker call that throws rather than
answering releases the claim at once.

No tracker, no token or no connector answers `NOT_CONFIGURED` before anything is sent. Every
configuration change and every issue is an audit event.

## Test proposals

```bash
curl -X POST "$LUPIN/api/v1/projects/$PROJECT/health/test-proposals" \
  -H "authorization: Bearer $OPERATOR_TOKEN" -H 'content-type: application/json' \
  -d '{"kind":"surviving-mutant","findingId":"…","sourceSnippet":"export function clamp…"}'
```

Two kinds of evidence:

- `surviving-mutant` — a `stryker/surviving-mutant` finding from a
  [mutation report](repository-health.md).
- `uncovered-lines` — `commit` and `path` of a commit whose diff coverage recorded uncovered
  changed lines.

The prompt is built from that evidence. Your server may have no checkout, so send the source as
`sourceSnippet` (at most 20 000 characters); without it the model is told to name what it
assumed. `testFramework` overrides the one the file extension implies.

The answer is stored as a unified diff that **creates one new file** beside the source —
`src/math.ts` gets `src/math.proposed.test.ts` — so it cannot overwrite an existing test, with the
rationale, model and token counts. `GET` on the same path lists the newest 50.

- **Nothing is applied.** No commit, push or pull request, and the proposed test is never run:
  whether it compiles and kills the mutant is for whoever applies it (`git apply`).
- No model provider configured (`KILO_GATEWAY_URL` and `KILO_API_KEY`, or `OLLAMA_BASE_URL`)
  answers `NOT_CONFIGURED`. An answer with no fenced code block is `MODEL_OUTPUT_UNUSABLE`.
- The model is the one chosen under **Settings → AI provider → Model**, picked from the models
  the provider lists (or `LUPIN_AI_MODEL`). With none chosen, it is the first model the provider
  lists. Narration and briefings use the same choice.
- Each proposal spends model budget, so it is an operator action, and it is recorded as a GenAI
  span under the agent `lupin-test-proposals` on the [agent runtime](agents.md) page.

## Model profiles

The installation's model choice applies everywhere by default. A workspace can also keep
named **model profiles** — one per provider (`ollama`, `vllm`, `openai-compatible`, `kilo`,
`anthropic`, `google`), model, http(s) endpoint with optional temperature, max tokens
and system prompt — on **Settings → AI provider**. Creating a profile leaves it **pending**;
an admin approves or rejects it with a note, and only an approved profile can be **activated**.
A workspace has at most one active profile: activating another deactivates the previous one.

Editing an approved profile returns it to pending and deactivates it, so the configuration an
admin reviewed is the one the gateway uses. While a profile is active it wins over the
installation's `ai.model` and base URL for the workspace's chat, test proposals and briefing
narration, and the gateway forces its model and sampling bounds. A profile may also be marked
**Zero data retention**; when its provider fails before the first streamed chunk, an ordinary
profile falls back once to the installation provider (recorded as an `ai.provider-fallback` audit
event), while a zero-data-retention profile never falls back. Prompt content and the profile's
system prompt pass through the product's secret redactor before any provider receives them. Every
create, update, approval, rejection, activation and deletion is an audit event, and a profile of
another workspace is not visible (`404`). If the active profile is deleted, the workspace falls
back to its installation AI settings.

## Rotating the vault key

Tracker and git tokens live in the vault. To rotate its secret, start the API once with the new
`VAULT_SECRET` and the old one as `VAULT_SECRET_PREVIOUS`: every entry of every workspace is
re-sealed in one transaction per workspace, and a later start with both still set changes
nothing. Remove `VAULT_SECRET_PREVIOUS` afterwards. An entry that opens under neither secret
stops the start with nothing changed in that workspace.

During a rolling restart, an instance still on the old secret cannot open an entry another has
already re-sealed, so restart every instance with both secrets set before removing
`VAULT_SECRET_PREVIOUS` from one of them. A single-node install has no such window.
