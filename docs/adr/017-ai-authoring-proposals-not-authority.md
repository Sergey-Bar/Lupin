# ADR-017: AI writes proposals, never authority

**Status:** accepted
**Date:** 2026-12-19
**Supersedes:** — (reverses the plan E §10 deferral of autonomous test generation, self-healing and autonomous AI changes)

## Context

Plan E §10 kept autonomous test generation and self-healing out of scope, because Lupin's position
is the independent verification and evidence plane: if it generated and approved its own tests it
would compete with the agents whose output it verifies, and lose that position. It also kept
autonomous AI changes out of scope, with AI advisory, cited and audited.

The Lupin 7.0 programme (§1.3, §6 and §8 of `.kilo/plans/1797406650327-lupin-7-five-ga-10-10-plan.md`)
brings governed authoring, self-healing, diagnosis and an agent platform into scope. The reversal
is deliberate, and it is bounded: AI writes proposals that a person approves, never authority that a
gate trusts.

## Decision

**Lupin may author, heal and explain, and every such action is a proposal with provenance that a
person accepts or rejects.**

1. **Authoring and self-healing produce reviewable proposals.** Generation from requirements,
   tickets, OpenAPI documents and recordings, and locator or flaky-test repair, write a proposal
   carrying its source input, model and prompt provenance, and an eval score. A proposal is applied
   through a pull request only after human approval; it is never auto-merged by default, and no
   proposal silently edits a stored test, a baseline or a gate.
2. **The same evaluation gate decides every proposal and every healed test.** The regression gate
   runs in CI and compares against the golden corpora; a healed test that fails the gate is not
   suggested as a repair.
3. **The verification path stays independent.** The agent that authored a test is never the
   authority that approves it. Gating still reads the recorded run, its evidence and the gate
   policy, not the model's answer.
4. **Every AI action is bounded and audited.** Model calls, proposals and accepted applications
   record an audit row naming the actor and the model, with the prompt and response held under the
   configured retention. Redaction runs before content leaves the installation, prompts and
   model profiles are versioned, and per-workspace budgets bound cost.
5. **Zero egress by default.** An installation sends nothing to a provider until an operator
   configures one for the workspace; the local model path is a first-class provider and is tested
   with a recorded transcript. Zero-data-retention flags are per provider profile.
6. **Answers carry their evidence.** Ask Lupin and the briefing narration cite the items they read
   and refuse an answer whose numbers are not supported by what they cited.

## Guardrail that keeps the evidence moat

The moat is not the absence of generation; it is that every number and verdict remains traceable
to recorded evidence and verifiable offline. Proposals never become a source of truth, human
approval is required before a change, the eval gate applies to authored output exactly as it does
to hand-written tests, and every action is audited. The scorecard criteria
`intelligence.eval-gate`, `intelligence.citations` and `intelligence.agent-audit` fail while any of
that is asserted without a probe.

## Consequences

- A customer can use Lupin's authoring without giving up independent verification; a reviewer can
  still reproduce the verdict from the evidence alone.
- The model gateway becomes a first-class component with profiles, approval, routing, budgets and
  redaction, rather than a single installation-wide model choice.
- An installation that configures no provider keeps every existing behaviour and sends no traffic;
  the air-gap profile remains complete for verification and reporting.
- Review debt is visible: unaccepted proposals expire or remain listed, and accepted ones carry the
  human approval that bound them.

## Evidence

- `apps/api/src/routes/test-proposals.ts` and `apps/api/src/services/test-proposal-service.ts` —
  proposals are stored, listed and audited, and neither route changes a repository.
- `packages/db/drizzle/0042_test_proposals.sql` — the proposal store.
- `packages/shared-contracts/src/schemas/test-proposals.ts` — the proposal contract.
- `packages/reporting/src/eval-regression.ts` and `apps/api/src/services/eval-runner.ts` — the
  regression comparison and the built-in eval runner the gate reads.
- The programme plan: `.kilo/plans/1797406650327-lupin-7-five-ga-10-10-plan.md`, §1.3, §6 and §8.
