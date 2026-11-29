# Run tests on this machine

A local install can run a repository's own commands on the machine that holds the
repository, with no second machine and no CI account. One flag mounts the folder, and one
map tells the runner where that folder is.

## Start with a folder

```bash
./start.sh --with-runner --repo /home/you/src/shop
```

On Windows:

```powershell
.\start.cmd --with-runner --repo C:\Work\shop
```

`--with-runner` with no `--repo` uses the current folder. The start script:

- mounts the folder read-write at `/repos/<name>` in the runner container, because a test
  command writes coverage, reports and caches beside the code;
- sets `LUPIN_REPO_PATH` to the host path;
- writes `RUNNER_REPO_MAP`, mapping the path the API stores to the path the runner sees;
- sets `RUNNER_REPO_ROOT=/repos`, so a job cannot execute outside the mount.

The values live in `.env`, so a later plain `./start.sh` keeps them. `./start.sh doctor`
checks that the folder still exists.

## Register the same folder

In Setup, connect the same folder. The API stores its host path; the runner translates it
through `RUNNER_REPO_MAP` before it resolves the command's working directory. If the paths
differ, the runner refuses the job rather than running in the wrong directory:

```text
The working directory is outside the registered repository.
```

To change folders, run `start --with-runner --repo the-new-path` again and update the
project's path in Setup. Both halves are the same folder; that is the whole contract.

## What runs

The Launch page scans the repository and lists the commands it declares. **Run everything**
orders them by the published suite order and starts each one through the same run path as a
single command. A campaign's verdict is derived from its children: a failed suite fails it,
and a suite with no run leaves it `unknown`, never `passed`.

## Local-only

`LUPIN_PROFILE=solo` (the default) makes no outbound call. The runner's network allows the
API and the web app; protected target URLs are refused unless the operator names them in
`RUNNER_ALLOWED_TARGET_URLS`. A suite that needs a public service is a reason to switch to
`startup`, not a reason to open the network for one job.

## Troubleshooting

| Symptom                                                    | What to do                                                                                                        |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| The job says the repository is outside the registered root | Re-run `start --with-runner --repo PATH` with the same folder Setup shows.                                        |
| The runner is healthy but no job starts                    | Confirm the project's path in Setup matches `LUPIN_REPO_PATH`; a subfolder is inside the mount, a sibling is not. |
| A command cannot write a report                            | The mount is read-write; check the command's artifact globs in the project's scan.                                |
| Docker is not installed                                    | Install Docker Desktop or Docker Engine; the runner runs beside the API in the same stack.                        |
