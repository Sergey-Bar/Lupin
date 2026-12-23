import { agentConfig, deploy, gate, report, testHygiene, upload, type Io } from './commands.js';
import { check } from './check-command.js';
import { diffGuard } from './diff-guard-command.js';
import { impact } from './impact-command.js';
import { CliError, EXIT } from './errors.js';
import { results } from './results-command.js';
import { runProject } from './run-command.js';
import { shard } from './shard-command.js';
import { test } from './test-command.js';
import { doctor, tools } from './tools-command.js';
import { quality } from './quality-command.js';
import { verdict } from './verdict-command.js';
import { proof } from './proof-verify.js';
import { recipe } from './recipe-command.js';
import { mobile } from './mobile-command.js';

export const HELP = `lupin — send CI evidence to a Lupin install.

Usage:
  lupin results --file <path> [--format <format>] [--branch <b>] [--commit <sha>] [--started-at <time>]
  lupin check [--html <out>] [--markdown <out>] [--json] [--fail-on-flaky] (--demo | -- <report…>)
  lupin upload --format <format> --file <path> [--branch <b>] [--commit <sha>] [--digest sha256:<hex>]
  lupin test --format <junit|playwright-json|ctrf|jest|vitest|pytest|mochawesome> --report <path> [--branch <b>] [--commit <sha>] -- <command…>
  lupin shard --total <n> --index <i> [--as-of <time>] (-- <files…> | --files-from <path>)
  lupin gate --branch <b> --commit <sha> [--pr <number>] [--post] [--allow-no-tests]
  lupin verdict --branch <b> --commit <sha> [--base <ref>] [--project <id>|--all-projects]
                [--changed-files <json|file|->] [--wait 15m] [--post] [--json]
  lupin diff-guard [--base <ref>] [--commit <sha>] [--pr <number>] [--dry-run] [--fail-on-findings]
  lupin impact [--base <ref>] [--format text|paths|json]
  lupin deploy --environment <name> --status success|failure [--sha <sha>] [--id <id>] [--url <url>]
  lupin agent-config [--branch <b>] [--commit <sha>] [--dir <path>]
  lupin test-hygiene [--branch <b>] [--commit <sha>] [--dir <path>] [--heuristics]
  lupin run [--recipe <ids>] [--exclude <ids>] [--dry-run] [--yes] [--offline] [--json] [--timeout 15m]
  lupin tools [--json]
  lupin tools pull [--json] [--cache <dir>]
  lupin doctor [--json]
  lupin quality [--window 7d|30d] [--project <id>] [--json]
  lupin report --out <path> [--window 7d|release] [--branch <b>]
  lupin proof verify --file <proof.json> [--revoked <list.json>] [--now <iso>]
  lupin recipe verify [--catalog <file>] [--signature <file>] [--public-key <file>] [--layout <dir>] [--json]
  lupin recipe add <recipe-id> [--catalog <file>] [--signature <file>] [--public-key <file>] [--layout <dir>] [--out <file>] [--json]
  lupin recipe export --out <dir> [--catalog <file>] [--signature <file>] [--public-key <file>] [--layout <dir>] [--json]
  lupin mobile verify --matrix <file> [--json]

\`test\` runs the command, sends its report, and exits with the command's own code, or 0 when
every failure is an approved quarantined test. The command runs without a shell; on Windows,
write \`-- cmd /c npx playwright test\`.

\`results\` imports a report your runner already wrote. Name the file and it detects JUnit,
Playwright JSON, CTRF, Jest, Vitest, Mocha and Allure; --format overrides the guess.

\`shard\` prints the files shard i of n should run, balanced by how long each took in recent
runs. It never drops a file: if the plan cannot be had, it prints them all.

\`run\` plans from the project's own scan and prints the steps; --yes starts each recipe in
turn and exits 1 on a failed test, 3 on infrastructure. It sends no configuration file.

\`report\` saves the cockpit as one HTML file that fetches nothing, to attach to a message or
publish as a CI artifact. It writes the file only if the server answered with a page.

\`proof verify\` checks an exported proof bundle offline: its canonical digest, its expiry and
an optional revocation list. It needs no Lupin connection and no token; it exits 1 when the
proof is tampered, expired or revoked.

\`recipe verify\` and \`recipe add\` default to the catalog shipped with the CLI when the working
directory carries no catalog files; \`--catalog\`, \`--signature\` and \`--public-key\` override it.
The public key is the trust anchor: \`--layout <dir>\` is verified against \`--public-key\` (the
shipped key when omitted) and a layout whose embedded key differs is refused. \`recipe export
--out <dir>\` writes the verified catalog as an OCI image layout for registry or air-gap
distribution. \`recipe verify\` refuses a tampered catalog, an unknown permission or a recipe
naming a plugin the catalog does not carry, and \`recipe add <id>\` writes the recipe, its
plugin permissions and the catalog digest into \`.lupin/recipes.json\` (or \`--out\`), merging
by id.
\`mobile verify --matrix <file>\` validates a device matrix offline (version 1, one of Appium,
Maestro or Detox, the app and the provider for each device) and prints the W3C capabilities an
Appium provider hub expects; it makes no network call and needs no provider credential.

\`quality\` prints the Quality Index: the composite, all six dimensions with the ones this
install could not measure marked \`unknown\`, the drivers that moved them, and the one action
with the largest expected gain. \`--json\` prints the API's answer verbatim.

\`gate --post\` posts the gate's status, check run and comment to the pull request with the
job's own GITHUB_TOKEN, when the install holds no token of its own. GITHUB_TOKEN goes only to
GITHUB_API_URL, never to Lupin, and a GitHub refusal never changes the exit code.

\`diff-guard\` reads git diff <base>...HEAD here and reports changes that weaken the tests:
deleted tests, added skips, removed or loosened assertions, lowered thresholds, CI steps that
cannot fail, added retries. It sends kinds, paths and line numbers, never a line of source;
--dry-run sends nothing. The base defaults to LUPIN_BASE, then origin/$GITHUB_BASE_REF.

\`verdict\` answers whether this branch can merge: the gate, the test impact and the flakiness
of the head, under the project's \`health.branchVerdict\` policy. It reads the change from git
when --changed-files is not given, posts nothing without --post, and exits 1 when a check fails.

\`impact\` prints the tests to run first for this branch's change: the test files it touched and
the tests named after the source files it touched, with the changed sources no test is named
after. It reads git here and sends nothing, so it needs no token. --format paths prints one test
file per line for a test runner, or every test file when a manifest, lockfile or test config
changed.

Every command takes --project <id>, or reads LUPIN_PROJECT.
Environment: LUPIN_URL (https://, or http:// to loopback only), LUPIN_TOKEN (lup_…).
Exit codes: 0 done or gate passed, 1 gate failed, 2 usage, 3 refused or unreachable, 4 credential refused.
\`test\` exits with its command's code instead, and 127 when the command could not start.`;

type Command = (
  argv: readonly string[],
  io: Io & { err: (line: string) => void },
) => Promise<number>;

const COMMANDS: Readonly<Record<string, Command>> = {
  results,
  check,
  upload,
  test,
  shard,
  gate,
  deploy,
  report,
  'diff-guard': diffGuard,
  impact,
  verdict,
  'agent-config': agentConfig,
  'test-hygiene': testHygiene,
  run: runProject,
  tools,
  quality,
  proof,
  recipe,
  mobile,
  doctor,
};

/** One invocation. Never throws: every failure is a printed sentence and an exit code. */
export async function run(
  argv: readonly string[],
  io: Io & { err: (line: string) => void },
): Promise<number> {
  const [name, ...rest] = argv;
  if (name === undefined || name === 'help' || name === '--help' || name === '-h') {
    io.out(HELP);
    return name === undefined ? EXIT.usage : EXIT.ok;
  }
  const command = COMMANDS[name];
  if (command === undefined) {
    io.err(`Unknown command: ${name}\n\n${HELP}`);
    return EXIT.usage;
  }
  try {
    return await command(rest, io);
  } catch (error) {
    if (error instanceof CliError) {
      io.err(error.message);
      return error.exitCode;
    }
    io.err(error instanceof Error ? error.message : String(error));
    return EXIT.refused;
  }
}
