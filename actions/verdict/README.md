# Lupin branch verdict

One check per project and one pull-request comment answering **can this branch merge?**
— the gate, the change's test impact and the flakiness of the head, under the repository's
`health.branchVerdict` policy.

```yaml
permissions:
  contents: read
  checks: write
  pull-requests: write

steps:
  - uses: actions/checkout@v7
    with:
      fetch-depth: 0 # the diff needs the base
  - uses: Sergey-Bar/Lupin/actions/verdict@v5.2.0
    with:
      url: ${{ vars.LUPIN_URL }}
      token: ${{ secrets.LUPIN_TOKEN }}
      github-token: ${{ github.token }}
      # project: ${{ vars.LUPIN_PROJECT }}   # empty: every project whose checkout is this one
      # wait: 15m
```

The inputs are `url`, `token`, `project`, `base`, `wait`, `github-token` and `version`; the
one output is `verdict`.

The action runs `lupin verdict --post` from the `@lupin/cli` tarball attached to that release. It posts nothing itself, so the
two credentials never meet: `GITHUB_TOKEN` goes only to `GITHUB_API_URL` and `LUPIN_TOKEN`
only to `LUPIN_URL`. It refuses a non-loopback `http://` origin before the CLI is run.

The verdict is **not configured** by default, and that answers `neutral` with a comment
saying how to add the block — so enabling this workflow does not redden a repository's pull
requests on the day it lands. See [the guide](../../../site/guide/branch-verdict.md).
