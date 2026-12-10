import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Every enum column has a CHECK, and the omission fails before a migration is committed.
 *
 * `enum-constraints.test.ts` is the right proof: it applies the real migration graph to a
 * fresh PGlite instance and reads the live catalogue, so it shows that the *database*
 * constrains every declared enum. It is also the wrong place to learn that an hour late —
 * it needs the migration to exist and a Postgres build to run.
 *
 * This is the source-level half. It reads the enum declarations out of the Drizzle schema
 * and looks for the constraint by the name the schema and the generator agree on,
 * `<table>_<column>_check`, in the table's own `check(...)` list **or** in any committed
 * migration. A new `text(..., { enum })` with neither fails here, before `db:generate`
 * can produce a migration that leaves the column unconstrained. The 5.2.0 case,
 * `branch_verdict_inputs.source`, is covered: 0069 carries its CHECK and the schema now
 * declares it.
 *
 * What it deliberately does not decide: whether the permitted values match the declared
 * ones. That is `enum-constraints.test.ts`'s job against the live catalogue, and a second
 * copy of it here would be a second authority on the value list.
 *
 * Legacy columns whose CHECK was hand-written in 0009 are accepted from the migration
 * graph because that is where the constraint genuinely lives; requiring every one to be
 * restated in the schema would generate a duplicate ADD that the migration cannot apply.
 */

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const schemaDirectory = path.join(repoRoot, 'packages/db/src/schema');
const migrationDirectory = path.join(repoRoot, 'packages/db/drizzle');

export interface DeclaredEnum {
  file: string;
  table: string;
  column: string;
  block: string;
}

/** The text of one table's declaration: up to the next export or section divider. */
function tableBlock(rest: string): string {
  const next = rest.search(/\nexport const |\n\/\/ ───/);
  return next === -1 ? rest : rest.slice(0, next);
}

/** Every `text(..., { enum: [...] })` column in a schema source. */
export function declaredEnums(files: { name: string; source: string }[]): DeclaredEnum[] {
  const found = new Map<string, DeclaredEnum>();
  for (const { name, source } of files) {
    for (const tableMatch of source.matchAll(/export const \w+ = pgTable\(\s*\n?\s*'(\w+)',/g)) {
      const table = tableMatch[1];
      const rest = source.slice(tableMatch.index + tableMatch[0].length);
      const block = tableBlock(rest);
      for (const column of block.matchAll(/(\w+):\s*text\(\s*'(\w+)'\s*,\s*\{([\s\S]*?)\}\s*\)/g)) {
        if (!/enum:\s*\[/.test(column[3] ?? '')) continue;
        const columnName = column[2];
        found.set(`${table}.${columnName}`, { file: name, table, column: columnName, block });
      }
    }
  }
  return [...found.values()];
}

/** The constraints a migration file names, as `TABLE_COLUMN_CHECK` in any case. */
function migrationsThatName(name: string, migrations: string[]): number {
  const pattern = new RegExp(`CONSTRAINT\\s+"?${name}"?\\s+CHECK`, 'i');
  return migrations.filter((sql) => pattern.test(sql)).length;
}

export function missingChecks(
  declarations: { table: string; column: string; block: string }[],
  migrations: string[],
): string[] {
  const missing: string[] = [];
  for (const { table, column, block } of declarations) {
    const name = `${table}_${column}_check`;
    const inSchema = new RegExp(`check\\(\\s*'${name}'`).test(block);
    if (inSchema) continue;
    if (migrationsThatName(name, migrations) > 0) continue;
    missing.push(`${table}.${column} has no '${name}' CHECK in the schema or a migration`);
  }
  return missing;
}

function schemaFiles() {
  return readdirSync(schemaDirectory)
    .filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts'))
    .map((name) => ({ name, source: readFileSync(path.join(schemaDirectory, name), 'utf8') }));
}

function migrationFiles() {
  return readdirSync(migrationDirectory)
    .filter((name) => name.endsWith('.sql'))
    .map((name) => readFileSync(path.join(migrationDirectory, name), 'utf8'));
}

describe('enum columns have a source-level CHECK', () => {
  it('finds the declarations to check', () => {
    // An empty list would make the assertion below vacuous, which is the failure this
    // suite exists to prevent. 0066 dropped fourteen dormant tables and their enum
    // columns, which left this many.
    expect(declaredEnums(schemaFiles()).length).toBeGreaterThanOrEqual(11);
  });

  it('reports a column whose constraint is nowhere', () => {
    // The detector must be able to fail. A test that cannot report a missing CHECK is
    // a test that passes on every tree, including the one this gate was added for.
    const missing = missingChecks(
      [
        {
          table: 'example',
          column: 'state',
          block:
            "export const example = pgTable('example', { state: text('state', { enum: ['a'] }) }, (table) => []);",
        },
      ],
      [],
    );
    expect(missing).toEqual([
      "example.state has no 'example_state_check' CHECK in the schema or a migration",
    ]);
  });

  it('accepts a constraint declared in the schema, in a migration, or both', () => {
    const inSchema = missingChecks(
      [
        {
          table: 'example',
          column: 'state',
          block: "check('example_state_check', sql`${table.state} IN ('a')`)",
        },
      ],
      [],
    );
    const inMigration = missingChecks(
      [{ table: 'example', column: 'state', block: '' }],
      ['ALTER TABLE "example" ADD CONSTRAINT "example_state_check" CHECK ("state" IN (\'a\'));'],
    );
    expect([...inSchema, ...inMigration]).toEqual([]);
  });

  it('every declared enum column names its CHECK', () => {
    expect(missingChecks(declaredEnums(schemaFiles()), migrationFiles())).toEqual([]);
  });
});
