/**
 * Traceability completeness over the Quality Desk traceability matrix.
 *
 * A requirement is **proven** when it has at least one live case and one of those cases carries
 * a passing manual result or an automated test link. A requirement with no live case, or whose
 * cases have neither, is unproven and the gate fails: a requirement with no evidence is the gap
 * the matrix exists to show. Deleted cases keep their history but do not count as proof.
 */

/**
 * @param {unknown} entry
 * @returns {boolean}
 */
function isLiveCase(entry) {
  return (
    typeof entry === 'object' &&
    entry !== null &&
    /** @type {Record<string, unknown>} */ (entry).deleted !== true
  );
}

/**
 * @param {unknown} entry
 * @returns {boolean}
 */
function caseHasEvidence(entry) {
  const recordCase = /** @type {Record<string, unknown>} */ (entry);
  const passed = recordCase.latestResult === 'passed';
  const automated =
    Array.isArray(recordCase.automatedTests) && recordCase.automatedTests.length > 0;
  return passed || automated;
}

/**
 * @param {unknown} item
 * @returns {{ proven: true, entry: { id: string, title: string } } | { proven: false, entry: { id: string, title: string, reason: string } }}
 */
function requirementOutcome(item) {
  if (typeof item !== 'object' || item === null) {
    throw new Error('Each requirement must be an object');
  }
  const requirement = /** @type {Record<string, unknown>} */ (item);
  const id = typeof requirement.id === 'string' ? requirement.id : '';
  const title = typeof requirement.title === 'string' ? requirement.title : '';
  const cases = Array.isArray(requirement.cases) ? requirement.cases.filter(isLiveCase) : [];
  if (cases.length === 0) {
    return { proven: false, entry: { id, title, reason: 'no live case is linked' } };
  }
  if (cases.some(caseHasEvidence)) return { proven: true, entry: { id, title } };
  return {
    proven: false,
    entry: { id, title, reason: 'no passing result or automated test is linked' },
  };
}

/**
 * @param {unknown} gapsRaw
 * @returns {{ requirementsWithoutCases: string[], casesWithoutRequirement: string[], casesWithoutResult: string[] }}
 */
function gapsOf(gapsRaw) {
  if (typeof gapsRaw !== 'object' || gapsRaw === null) {
    return { requirementsWithoutCases: [], casesWithoutRequirement: [], casesWithoutResult: [] };
  }
  const gaps = /** @type {Record<string, unknown>} */ (gapsRaw);
  return {
    requirementsWithoutCases: stringsOf(gaps.requirementsWithoutCases),
    casesWithoutRequirement: stringsOf(gaps.casesWithoutRequirement),
    casesWithoutResult: stringsOf(gaps.casesWithoutResult),
  };
}

/**
 * @param {unknown} input
 * @returns {{
 *   totalRequirements: number,
 *   proven: Array<{ id: string, title: string }>,
 *   unproven: Array<{ id: string, title: string, reason: string }>,
 *   gaps: { requirementsWithoutCases: string[], casesWithoutRequirement: string[], casesWithoutResult: string[] },
 *   ok: boolean,
 * }}
 */
export function assessTraceability(input) {
  if (typeof input !== 'object' || input === null) {
    throw new Error('Traceability input must be a JSON object');
  }
  const record = /** @type {Record<string, unknown>} */ (input);
  if (!Array.isArray(record.requirements)) {
    throw new Error('Traceability input must carry a requirements array');
  }
  /** @type {Array<{ id: string, title: string }>} */
  const proven = [];
  /** @type {Array<{ id: string, title: string, reason: string }>} */
  const unproven = [];
  for (const item of record.requirements) {
    const outcome = requirementOutcome(item);
    if (outcome.proven) proven.push(outcome.entry);
    else unproven.push(outcome.entry);
  }
  return {
    totalRequirements: record.requirements.length,
    proven,
    unproven,
    gaps: gapsOf(record.gaps),
    ok: unproven.length === 0,
  };
}

/** @param {unknown} value @returns {string[]} */
function stringsOf(value) {
  return Array.isArray(value) ? value.filter((entry) => typeof entry === 'string') : [];
}

/**
 * @param {ReturnType<typeof assessTraceability>} result
 * @returns {string}
 */
export function formatTraceabilityReport(result) {
  const lines = [
    `Traceability: ${String(result.proven.length)} of ${String(result.totalRequirements)} requirement(s) proven.`,
  ];
  for (const entry of result.unproven) {
    lines.push(`UNPROVEN ${entry.id} (${entry.title}): ${entry.reason}`);
  }
  lines.push(
    `Gaps: ${String(result.gaps.requirementsWithoutCases.length)} requirement(s) without cases, ` +
      `${String(result.gaps.casesWithoutRequirement.length)} case(s) without a requirement, ` +
      `${String(result.gaps.casesWithoutResult.length)} case(s) without a result.`,
  );
  return lines.join('\n');
}
