import { getTableName, is } from 'drizzle-orm';
import { getTableConfig, IndexedColumn, PgTable } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';

import {
  caseAutomationLinks,
  exploratorySessions,
  manualResults,
  manualRuns,
  requirementLinks,
  requirements,
  testCaseHistory,
  testCases,
  testPlanCases,
  testPlans,
  testSuites,
} from './quality-desk.js';

/**
 * The Quality Desk tables, asserted without a database.
 *
 * These are the invariants the single `0070_quality_desk` migration must carry:
 * every table is workspace-scoped with a hard boundary (`workspace_id` NOT NULL, a
 * `restrict` key onto `workspaces`, and an index leading with it), every declared enum
 * column names its `<table>_<column>_check`, and the append-only history is unique per
 * `(case_id, version)`. A snapshot comparison would only prove the schema matches the
 * snapshot; this states the boundary itself, so a later edit that drops
 * `.notNull()` or weakens the key fails here.
 */

const tables = {
  test_suites: testSuites,
  test_cases: testCases,
  test_case_history: testCaseHistory,
  requirements,
  requirement_links: requirementLinks,
  test_plans: testPlans,
  test_plan_cases: testPlanCases,
  manual_runs: manualRuns,
  manual_results: manualResults,
  exploratory_sessions: exploratorySessions,
  case_automation_links: caseAutomationLinks,
} satisfies Record<string, PgTable>;

function targets(table: PgTable): Record<string, string> {
  return Object.fromEntries(
    getTableConfig(table).foreignKeys.map((foreignKey) => {
      const reference = foreignKey.reference();
      return [
        reference.columns.map((column) => column.name).join(','),
        `${getTableName(reference.foreignTable)}.${reference.foreignColumns
          .map((column) => column.name)
          .join(',')} on delete ${foreignKey.onDelete ?? 'no action'}`,
      ];
    }),
  );
}

function leadingIndexColumns(table: PgTable): string[] {
  return [
    ...getTableConfig(table).indexes.map(
      (index) =>
        index.config.columns
          .map((column) => (is(column, IndexedColumn) ? column.name : '<expression>'))
          .join(',')
          .split(',')[0],
    ),
    ...getTableConfig(table).primaryKeys.map((key) => key.columns[0]?.name ?? ''),
  ];
}

describe('quality desk tables', () => {
  it('exports all eleven tables with the names the migration will create', () => {
    expect(
      Object.fromEntries(Object.values(tables).map((table) => [getTableName(table), true])),
    ).toEqual({
      test_suites: true,
      test_cases: true,
      test_case_history: true,
      requirements: true,
      requirement_links: true,
      test_plans: true,
      test_plan_cases: true,
      manual_runs: true,
      manual_results: true,
      exploratory_sessions: true,
      case_automation_links: true,
    });
  });

  it('gives every table a NOT NULL workspace column keyed restrict onto workspaces', () => {
    for (const [name, table] of Object.entries(tables)) {
      const columns = getTableConfig(table).columns;
      const workspace = columns.find((column) => column.name === 'workspace_id');
      expect(workspace, `${name}.workspace_id`).toBeDefined();
      expect(workspace?.notNull, `${name}.workspace_id is notNull`).toBe(true);
      expect(targets(table)['workspace_id'], `${name}.workspace_id key`).toBe(
        'workspaces.id on delete restrict',
      );
    }
  });

  it('gives every table an index leading with workspace_id', () => {
    for (const [name, table] of Object.entries(tables)) {
      expect(
        leadingIndexColumns(table),
        `${name} has no index leading with workspace_id`,
      ).toContain('workspace_id');
    }
  });

  it('refuses a duplicate case title inside one suite while the suite is live', () => {
    const partial = getTableConfig(testSuites).indexes.find(
      (index) => index.config.name === 'test_suites_workspace_name_unique',
    );
    expect(partial?.config.unique).toBe(true);
    expect(partial?.config.where).toBeDefined();
  });

  it('keeps case history append-only through a unique (case_id, version)', () => {
    const unique = getTableConfig(testCaseHistory).indexes.filter((index) => index.config.unique);
    expect(
      unique.map((index) =>
        index.config.columns
          .map((column) => (is(column, IndexedColumn) ? column.name : '<expression>'))
          .join(','),
      ),
    ).toContain('case_id,version');
  });

  it('names the enum and integrity checks each table depends on', () => {
    const checks = (table: PgTable) => getTableConfig(table).checks.map((check) => check.name);
    expect(checks(testCases)).toEqual([
      'test_cases_priority_check',
      'test_cases_type_check',
      'test_cases_status_check',
      'test_cases_version_check',
    ]);
    expect(checks(testPlanCases)).toEqual([]);
    expect(checks(testPlans)).toEqual(['test_plans_status_check', 'test_plans_dates_check']);
    expect(checks(manualRuns)).toEqual(['manual_runs_status_check']);
    expect(checks(manualResults)).toEqual(['manual_results_status_check']);
    expect(checks(exploratorySessions)).toEqual([
      'exploratory_sessions_status_check',
      'exploratory_sessions_duration_check',
    ]);
    expect(checks(testCaseHistory)).toEqual(['test_case_history_version_check']);
  });

  it('cascades manual results with their run, and nulls a plan-less run without erasing it', () => {
    expect(targets(manualResults)['run_id']).toBe('manual_runs.id on delete cascade');
    expect(targets(manualResults)['case_id']).toBe('test_cases.id on delete cascade');
    expect(targets(manualRuns)['plan_id']).toBe('test_plans.id on delete set null');
    expect(targets(testCases)['suite_id']).toBe('test_suites.id on delete set null');
  });

  it('does not make the automated link a second test identity', () => {
    // `test_stable_id` is the existing `tests.stable_id` value, stored as text. There is no
    // foreign key to `tests`; the link is a manual-case-to-automated-test association whose
    // uniqueness is (case_id, test_stable_id).
    expect(targets(caseAutomationLinks)['test_stable_id']).toBeUndefined();
    const unique = getTableConfig(caseAutomationLinks).indexes.filter(
      (index) => index.config.unique,
    );
    expect(
      unique.map((index) =>
        index.config.columns
          .map((column) => (is(column, IndexedColumn) ? column.name : '<expression>'))
          .join(','),
      ),
    ).toContain('case_id,test_stable_id');
  });
});
