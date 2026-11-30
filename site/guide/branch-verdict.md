# The branch verdict

One answer to one question: **can this branch merge?**

Lupin already knew the pieces separately — the repository gate, which tests a change
touches, and how flaky the head run was. The branch verdict joins them under one policy
and gives every project on a monorepo its own check, so a pull request reads as one verdict
and one comment rather than three pages a reviewer has to reconcile.

## Turn it on

The verdict is **off until a project enables it**. In the repository's `lupin.config.json`:

```json
{
  "health": {
    "branchVerdict": {
      "enabled": true
    }
  }
}
```

The block is strict: an unknown key is a project-scan error, and a value that does not parse
is reported as a `not_configured` verdict naming the field — never a crash on a pull request.

| Key                     | Default     | What it does                                                           |
| ----------------------- | ----------- | ---------------------------------------------------------------------- |
| `enabled`               | `false`     | Whether the verdict is enforced. Off is neutral, not red.              |
| `impact.mode`           | `"enforce"` | `"advisory"` reports impact without letting an unmeasured file decide. |
| `impact.ignore`         | `[]`        | Repository-relative globs that never need coverage, e.g. `docs/**`.    |
| `impact.blockOnUnknown` | `true`      | Whether an unknown answer fails the check or is neutral.               |
| `waitTimeoutMs`         | `900000`    | The longest the CLI (and the page's advice) waits for a head run.      |

Flakiness has **one authority**: the workspace's `QualityPolicy.maxFlakyRate`. There is no
second allowance in this block.

## Run it in CI

```yaml
- uses: actions/checkout@v7
  with:
    fetch-depth: 0 # the diff needs the base

- uses: Sergey-Bar/Lupin/actions/verdict@v5.2.0
  with:
    url: ${{ vars.LUPIN_URL }}
    token: ${{ secrets.LUPIN_TOKEN }}
    project: ${{ vars.LUPIN_PROJECT }} # empty: every project whose checkout is this one
    github-token: ${{ github.token }}
```

Without a `project`, the action posts **one check per project** and **one comment** with a
row per project. The job's `GITHUB_TOKEN` writes the check and the comment; the Lupin token is
sent only to the install, and neither is sent to the other's host.

The same thing from a pipeline that is not GitHub Actions:

```bash
lupin verdict --branch "$BRANCH" --commit "$SHA" --base origin/main --wait 15m
```

`--changed-files <json|file|->` sends the replaced-file list instead of reading git, for a
job that does not check out the repository. `--project <id>` targets one project;
`--all-projects` requires the project's `repoPath` to resolve to the current directory.
`--post` needs `GITHUB_TOKEN`, `GITHUB_REPOSITORY` and a pull-request number.

A recorded run:

```text
$ lupin verdict --branch feature/cart --commit 9f2c1a4 --wait 15m
Branch verdict on feature/cart (9f2c1a4d2e1): passed
- Every check passed.
```

## What it reads

The caller sends the changed files, their status and the line numbers each change added. The
server validates every path as repository-relative, stores that snapshot, and evaluates:

- **the gate** — the same repository-health gate the rest of the product uses, with its own
  reasons;
- **the head's tests** — every run recorded for that commit, with unfinished runs leaving the
  answer `unknown`;
- **the commit's line map** — the coverage a `lcov`, `cobertura`, `jacoco-xml` or
  `go-coverprofile` upload stored for that SHA;
- **the policy** — read from `lupin.config.json`, and its sha256 recorded on the verdict.

Nothing about the answer is stored. The snapshot is the input; the verdict is derived every
time it is read, so a policy change or a late report is a new answer rather than a stale one.

## What the states mean

| State            | When                                                                                                   |
| ---------------- | ------------------------------------------------------------------------------------------------------ |
| `passed`         | The gate passed, no test failed, and no required file's coverage is unknown.                           |
| `failed`         | The gate failed, a test failed, or the flaky rate is over the allowance.                               |
| `unknown`        | A run is still going, no run is recorded, the gate has no result, or a required file was not measured. |
| `not_configured` | The project has no policy, or its policy does not parse. Always says which.                            |

A changed source file with **no coverage entry is `unknown`, never covered**. A test named
after the file is listed beside it with the source `named`; that is a name, not attribution.
A test file that changed needs no coverage of its own — running it is the point. Deleted
files, documentation and paths the policy ignores are `not_applicable`, which never affects
the verdict.

When `impact.mode` is `advisory`, an unmeasured file is reported and cannot stop a pass.
`blockOnUnknown: false` keeps the verdict `unknown` but makes the check neutral.

## Monorepos

`GET /api/v1/branch-verdict?branch=…&commit=…` answers for every **enabled** project in the
workspace, and the aggregate is:

- `failed` if any project failed;
- `unknown` if none failed and any project is unknown;
- `passed` only when every enabled project passed;
- `not_configured` when no project has a policy.

The comment is ordered by the projects the server returns, and every row links to that
project's branch page.

## The page, the API and the check

- `/dashboard/branches/:branch?commit=<sha>` shows the aggregate sentence, each project's
  gate, test and impact numbers, the policy source and hash, and the impact table.
- `POST /api/v1/projects/:id/branch-verdict` (operator) records the snapshot and evaluates.
- `GET /api/v1/projects/:id/branch-verdict?branch=&commit=` (viewer) evaluates the stored
  snapshot; no snapshot is `not_configured`, naming what is missing.
- `GET /api/v1/branch-verdict` (viewer) is the monorepo aggregate. An optional `repoPath`
  narrows it to one checkout.

## Bounds worth knowing

- **No per-test attribution.** The product has no per-test coverage map, so a named test is
  listed and never claimed to cover a line.
- **A renamed test path list is by name.** `selectTests` finds `cart.ts` → `cart.test.ts`,
  `__tests__/cart.ts`, `test_cart.py`, `cart_test.go`; a test that covers a file it is not
  named after is not found.
- **One check per project.** A required status names one project, so a monorepo needs each
  name added to its branch protection rather than one global check.
- **The snapshot is the caller's.** The server validates paths against the repository root but
  does not re-read the checkout, so a snapshot is trusted to describe the commit the caller
  named.
- **Retention is 200 snapshots per project**, pruned on write. The evidence a verdict reads
  (reports, runs, coverage) has its own retention.
