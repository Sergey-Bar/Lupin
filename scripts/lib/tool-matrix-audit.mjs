/**
 * The tool-matrix audit (plan Phase 7, item 1).
 *
 * `docs/quality/tool-matrix.md` is the breadth authority: 46 rows, 36 targeted `execute`, 7
 * `ingest`, 3 `deferred`. A target level is not a claim until the install carries a recipe
 * that executes it and the evidence it cites exists. This module reads the matrix as data,
 * cross-checks the recipe catalog the runner actually carries, and reports every row that is
 * still a plan rather than a capability.
 *
 * Advisory by default, so it can be run during Wave 3 without failing every gate on work that
 * has not landed; `--strict` is the release gate the plan asks for. Neither mode ever raises a
 * level: the matrix's target column is read, never written.
 */

/** The levels a target cell may name. */
export const TARGET_LEVELS = ['execute', 'ingest', 'detect', 'recommend', 'deferred', 'built-in'];

/** The tool labels whose recipe id differs from their catalogue id. */
/** @type {Readonly<Record<string, string>>} */
const RECIPE_FOR_TOOL = {
  Playwright: 'playwright',
  Cypress: 'cypress',
  k6: 'k6-load',
  'OWASP ZAP': 'zap-baseline',
  Bruno: 'bruno',
};

/** @param {unknown} value @returns {value is Record<string, unknown>} */
function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * The matrix rows, as data.
 *
 * A row is the five cells of the table; a header, a separator and any prose line is skipped.
 * `split('|')` is enough because no cell in this table contains an escaped pipe — and a parser
 * that guessed otherwise would be a second markdown reader with its own edge cases.
 *
 * @param {string} markdown the matrix document
 * @returns {Array<{ category: string, tool: string, current: string, target: string, evidence: string, line: number }>}
 */
export function parseToolMatrix(markdown) {
  /** @type {Array<{ category: string, tool: string, current: string, target: string, evidence: string, line: number }>} */
  const rows = [];
  markdown.split(/\r?\n/u).forEach((text, index) => {
    if (!text.startsWith('|')) return;
    const cells = text
      .slice(1, text.endsWith('|') ? -1 : undefined)
      .split('|')
      .map((cell) => cell.trim());
    if (cells.length !== 5) return;
    if (cells[0] === 'Category' || /^:?-{2,}/u.test(cells[0])) return;
    rows.push({
      category: cells[0],
      tool: cells[1],
      current: cells[2],
      target: cells[3],
      evidence: cells[4],
      line: index + 1,
    });
  });
  return rows;
}

/**
 * The target levels a cell names.
 *
 * `execute (isolated)` is `execute` with a qualifier, not a sixth level. `—` means the row has
 * no target level, which is a finding rather than an empty list to ignore.
 *
 * @param {string} cell the target cell
 * @returns {string[]}
 */
export function targetLevels(cell) {
  return cell
    .replaceAll(/\([^)]*\)/gu, ' ')
    .split(/[,/]/u)
    .map((part) => part.trim())
    .filter((part) => part !== '' && part !== '—');
}

/**
 * Every backticked token in an evidence cell that looks like a path this repository could
 * have. A bare `catalog` or a vendor name is not a path and is not checked; a path that does
 * not exist is the finding.
 *
 * @param {string} evidence the evidence cell
 * @returns {string[]}
 */
export function citedPaths(evidence) {
  const paths = [];
  for (const match of evidence.matchAll(/`([^`]+)`/gu)) {
    const value = match[1];
    if (value === undefined) continue;
    // A bare file name (`vitest-json.ts`), a capability id (`tool.k6`) or a scoped package
    // (`@usebruno/cli`) is a reference into a directory the prose names, not a repo-relative
    // path; only a path with a separator and no package scope can be checked without guessing.
    if (value.includes('/') && !value.startsWith('@')) paths.push(value);
  }
  return paths;
}

/**
 * The recipe id a matrix tool label would use, when the mapping is known.
 * @param {string} label
 */
export function recipeIdForLabel(label) {
  const direct = RECIPE_FOR_TOOL[label];
  if (direct !== undefined) return direct;
  const first = label.split('/')[0];
  return first === undefined
    ? undefined
    : first
        .trim()
        .toLowerCase()
        .replaceAll(/[^a-z0-9]+/gu, '-');
}

/**
 * @param {{ tool: string, line: number, target: string, evidence: string }} row
 * @param {Map<string, { id: string, support: string, image?: string | null, reportFormat?: string | null }>} recipesById
 * @param {Readonly<Record<string, unknown>>} recordings
 * @param {(path: string) => boolean} exists
 * @param {{ execute: number, ingest: number, deferred: number }} counts
 * @returns {Array<{ kind: string, tool: string, message: string }>}
 */
function auditRow(row, recipesById, recordings, exists, counts) {
  /** @type {Array<{ kind: string, tool: string, message: string }>} */
  const findings = [];
  const levels = targetLevels(row.target);
  findings.push(...levelFindings(row, levels, counts));
  if (levels.length === 0) return findings;
  findings.push(...evidenceFindings(row, exists));
  const recipeId = recipeIdForLabel(row.tool);
  const recipe = recipeId === undefined ? undefined : recipesById.get(recipeId);
  if (levels.includes('execute')) {
    if (recipe === undefined) findings.push(...recipeFindings(row, recipeId));
    else findings.push(...recordingFindings(row, recipe, recordings[recipe.id], exists));
  }
  return findings;
}

/**
 * Audit the matrix against the recipe catalogue, the recordings and the tree.
 *
 * @param {object} input
 * @param {string} input.markdown the matrix document
 * @param {readonly { id: string, support: string, image?: string | null, reportFormat?: string | null }[]} input.recipes the parsed tool catalog
 * @param {Readonly<Record<string, unknown>>} [input.recordings] the recordings, keyed by recipe id
 * @param {(path: string) => boolean} input.exists whether a cited path exists in the tree
 * @param {{ execute: number, ingest: number, deferred: number }} [input.required] the counts the matrix declares
 * @returns {{ findings: Array<{ kind: string, tool: string, message: string }>, counts: { execute: number, ingest: number, deferred: number, rows: number } }}
 */
export function auditToolMatrix(input) {
  const rows = parseToolMatrix(input.markdown);
  /** @type {Array<{ kind: string, tool: string, message: string }>} */
  const findings = [];
  const counts = { execute: 0, ingest: 0, deferred: 0, rows: rows.length };
  const recipesById = new Map(input.recipes.map((recipe) => [recipe.id, recipe]));
  const recordings = input.recordings ?? {};

  if (rows.length === 0) {
    findings.push({
      kind: 'empty-matrix',
      tool: '*',
      message: 'the matrix parsed no rows, so this audit measured nothing',
    });
  }

  for (const row of rows) {
    findings.push(...auditRow(row, recipesById, recordings, input.exists, counts));
  }
  findings.push(...countFindings(counts, input.required));
  return { findings, counts };
}

/**
 * A row's level must be a level, and its counts are read from the target it states.
 * @param {{ tool: string, line: number }} row
 * @param {string[]} levels
 * @param {{ execute: number, ingest: number, deferred: number }} counts
 */
function levelFindings(row, levels, counts) {
  /** @type {Array<{ kind: string, tool: string, message: string }>} */
  const findings = [];
  if (levels.length === 0) {
    findings.push({
      kind: 'no-level',
      tool: row.tool,
      message: `line ${String(row.line)}: ${row.tool} has no target level`,
    });
    return findings;
  }
  for (const level of levels) {
    if (!TARGET_LEVELS.includes(level)) {
      findings.push({
        kind: 'invalid-level',
        tool: row.tool,
        message: `line ${String(row.line)}: ${row.tool} targets \`${level}\`, which is not a level`,
      });
    }
  }
  if (levels.includes('execute')) counts.execute += 1;
  else if (levels.length === 1 && levels[0] === 'ingest') counts.ingest += 1;
  if (levels.includes('deferred')) counts.deferred += 1;
  return findings;
}

/**
 * Every repo-relative path a row cites must exist.
 * @param {{ tool: string, line: number, evidence: string }} row
 * @param {(path: string) => boolean} exists
 */
function evidenceFindings(row, exists) {
  /** @type {Array<{ kind: string, tool: string, message: string }>} */
  const findings = [];
  for (const path of citedPaths(row.evidence)) {
    if (!exists(path)) {
      findings.push({
        kind: 'missing-evidence',
        tool: row.tool,
        message: `line ${String(row.line)}: ${row.tool} cites \`${path}\`, which does not exist`,
      });
    }
  }
  return findings;
}

/**
 * An execute target needs a recipe this install carries.
 * @param {{ tool: string, line: number }} row
 * @param {string | undefined} recipeId
 */
function recipeFindings(row, recipeId) {
  return [
    {
      kind: 'no-recipe',
      tool: row.tool,
      message: `line ${String(row.line)}: ${row.tool} targets execute but this install carries no \`${String(recipeId)}\` recipe`,
    },
  ];
}

const SHA256 = /^[a-f0-9]{64}$/u;
// Fixed-width fields and one optional fraction; there is no nested quantifier over the same
// characters, so matching is linear. `detect-unsafe-regex` is the text heuristic that cannot
// see the fixed widths, and this is the one place it can be answered rather than obeyed.
// eslint-disable-next-line security/detect-unsafe-regex
const DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/u;

/**
 * An execute target needs a recorded run, and the recording must describe this recipe.
 *
 * The audit does not re-run the tool: that is `apps/runner/src/recipe-replay.test.ts`, which
 * needs a Docker daemon. What it decides is that the evidence the matrix claims exists, names
 * the image the catalog pins, and carries a report digest whose file is in the tree.
 *
 * @param {{ tool: string, line: number }} row
 * @param {{ id: string, image?: string | null, reportFormat?: string | null }} recipe
 * @param {unknown} recording
 * @param {(path: string) => boolean} exists
 */
function recordingFindings(row, recipe, recording, exists) {
  /** @type {Array<{ kind: string, tool: string, message: string }>} */
  const findings = [];
  const at = `line ${String(row.line)}: ${row.tool}`;
  const path = `docs/quality/recipe-recordings/${recipe.id}.json`;
  if (recording === undefined) {
    return [
      {
        kind: 'no-recording',
        tool: row.tool,
        message: `${at} targets execute but has no recording at \`${path}\``,
      },
    ];
  }
  if (!isRecord(recording)) {
    return [
      {
        kind: 'recording-invalid',
        tool: row.tool,
        message: `${at} has a recording that is not an object`,
      },
    ];
  }
  if (recording['recipeId'] !== recipe.id) {
    findings.push({
      kind: 'recording-invalid',
      tool: row.tool,
      message: `${at} recording names \`${String(recording['recipeId'])}\`, not \`${recipe.id}\``,
    });
  }
  if (typeof recording['recordedAt'] !== 'string' || !DATE.test(recording['recordedAt'])) {
    findings.push({
      kind: 'recording-invalid',
      tool: row.tool,
      message: `${at} recording has no ISO 8601 \`recordedAt\``,
    });
  }
  if (recording['status'] !== 'passed') {
    findings.push({
      kind: 'recording-failed',
      tool: row.tool,
      message: `${at} recording is \`${String(recording['status'])}\`; only a passed run is evidence`,
    });
  }
  if ('image' in recipe && recording['image'] !== recipe.image) {
    findings.push({
      kind: 'recording-image',
      tool: row.tool,
      message: `${at} recording ran \`${String(recording['image'])}\`, not the catalog's \`${String(recipe.image)}\``,
    });
  }
  findings.push(...reportFindings(row, recipe, recording['report'], exists));
  return findings;
}

/**
 * The report a recording carries must be the one the recipe promised, with a digest and a file.
 * @param {{ tool: string, line: number }} row
 * @param {{ reportFormat?: string | null }} recipe
 * @param {unknown} report
 * @param {(path: string) => boolean} exists
 */
function reportFindings(row, recipe, report, exists) {
  const at = `line ${String(row.line)}: ${row.tool}`;
  if (recipe.reportFormat === null || recipe.reportFormat === undefined) {
    return report === null
      ? []
      : [
          {
            kind: 'recording-report',
            tool: row.tool,
            message: `${at} promises no report but its recording carries one`,
          },
        ];
  }
  if (!isRecord(report)) {
    return [
      {
        kind: 'recording-report',
        tool: row.tool,
        message: `${at} declares \`${String(recipe.reportFormat)}\` but its recording has no report`,
      },
    ];
  }
  const file = report['file'];
  const sha256 = report['sha256'];
  const findings = [];
  if (typeof sha256 !== 'string' || !SHA256.test(sha256)) {
    findings.push({
      kind: 'recording-report',
      tool: row.tool,
      message: `${at} recording report has no sha256 digest`,
    });
  }
  if (typeof file !== 'string' || !exists(file)) {
    findings.push({
      kind: 'recording-report',
      tool: row.tool,
      message: `${at} recording cites report \`${String(file)}\`, which does not exist`,
    });
  }
  return findings;
}

/**
 * The declared counts are a floor, never a number the audit can raise.
 * @param {{ execute: number, ingest: number, deferred: number }} counts
 * @param {{ execute: number, ingest: number, deferred: number } | undefined} required
 */
function countFindings(counts, required) {
  if (required === undefined) return [];
  /** @type {Array<{ kind: string, tool: string, message: string }>} */
  const findings = [];
  for (const key of /** @type {const} */ (['execute', 'ingest', 'deferred'])) {
    if (counts[key] < required[key]) {
      findings.push({
        kind: 'count-low',
        tool: '*',
        message: `${String(counts[key])} rows target ${key}; the matrix declares ${String(required[key])}`,
      });
    }
  }
  return findings;
}

/**
 * The counts the matrix's own prose declares, or `undefined` when the sentence is absent.
 * @param {string} markdown
 */
export function declaredCounts(markdown) {
  const flat = markdown.replaceAll(/\s+/gu, ' ');
  const match =
    /\*\*(\d+) targeted `execute`\*\*,\s*\*\*(\d+) `ingest`\*\*,\s*\*\*(\d+)\s*`deferred`\*\*/u.exec(
      flat,
    );
  if (match === null) return undefined;
  return {
    execute: Number(match[1]),
    ingest: Number(match[2]),
    deferred: Number(match[3]),
  };
}

/**
 * Whether an unknown value is a recipe row this audit can read.
 * @param {unknown} value
 * @returns {boolean}
 */
export function isRecipeRow(value) {
  return isRecord(value) && typeof value['id'] === 'string' && typeof value['support'] === 'string';
}
