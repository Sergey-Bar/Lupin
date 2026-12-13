import { describe, expect, it } from 'vitest';
import {
  CanonicalFindingSchema,
  MAX_TEST_HYGIENE_FILE_BYTES,
  MAX_TEST_HYGIENE_FILES,
} from '@lupin/shared-contracts';
import {
  TEST_HYGIENE_RULES,
  TEST_HYGIENE_TOOL,
  isCiPath,
  isTestHygienePath,
  isTestSourcePath,
  scanTestHygiene,
  type TestHygieneFile,
  type TestHygieneRuleId,
} from './test-hygiene-scan.js';

function scan(files: TestHygieneFile[], includeHeuristics = false) {
  return scanTestHygiene(files, { includeHeuristics });
}

function rulesAt(path: string, text: string, includeHeuristics = false): string[] {
  return scan([{ path, text }], includeHeuristics).findings.map((finding) => finding.ruleId);
}

function only(ruleId: TestHygieneRuleId) {
  return (path: string, text: string, includeHeuristics = false) =>
    scan([{ path, text }], includeHeuristics).findings.filter(
      (finding) => finding.ruleId === ruleId,
    );
}

const test = (text: string) => rulesAt('src/example.test.ts', text);

describe('paths', () => {
  it.each([
    'src/a.test.ts',
    'src/a.spec.tsx',
    'src/a.cy.js',
    'pkg/a_test.go',
    'tests/test_a.py',
    'test_a.py',
    'src/FooTest.java',
    'app/src/ExampleTest.kt',
    'src/ExampleTests.cs',
    'src/conftest.py',
    'e2e/login.ts',
    '__tests__/a.ts',
    '.github/workflows/ci.yml',
    '.github/actions/health/action.yaml',
    '.gitlab-ci.yml',
    'ci/Jenkinsfile',
    'azure-pipelines.yml',
    'bitbucket-pipelines.yml',
  ])('is test or CI source: %s', (path) => {
    expect(isTestHygienePath(path)).toBe(true);
  });

  it.each(['src/index.ts', 'README.md', 'docs/guide.md', '.github/ISSUE_TEMPLATE/a.yml'])(
    'is not test or CI source: %s',
    (path) => {
      expect(isTestHygienePath(path)).toBe(false);
    },
  );

  it('separates test source from CI configuration', () => {
    expect(isTestSourcePath('.github/workflows/ci.yml')).toBe(false);
    expect(isCiPath('.github/workflows/ci.yml')).toBe(true);
    expect(isCiPath('src/a.test.ts')).toBe(false);
  });
});

describe('focused test', () => {
  const focused = only('test-hygiene/focused-test');
  it.each([
    "it.only('x', () => {});",
    "test.only('x', () => {});",
    "describe.only('x', () => {});",
    "fit('x', () => {});",
    "fdescribe('x', () => {});",
    "ftest('x', () => {});",
  ])('fires on %s', (line) => {
    expect(focused('src/a.test.ts', line)).toHaveLength(1);
  });

  it.each([
    "it('only a name', () => {});",
    '// it.only("x", () => {});',
    'const code = "it.only(";',
    "const s = 'fit(';",
  ])('is quiet on %s', (line) => {
    expect(focused('src/a.test.ts', line)).toHaveLength(0);
  });
});

describe('skipped test', () => {
  const skipped = only('test-hygiene/skipped-test');
  it.each([
    "it.skip('x', () => {});",
    "test.todo('x');",
    "test.fixme('x');",
    "xit('x', () => {});",
    "xdescribe('x', () => {});",
  ])('fires on %s', (line) => {
    expect(skipped('src/a.test.ts', line)).toHaveLength(1);
  });
  it('reads the language forms', () => {
    expect(skipped('src/FooTest.java', '@Disabled("flaky")')).toHaveLength(1);
    expect(skipped('src/FooTest.java', '@Ignore')).toHaveLength(1);
    expect(skipped('tests/test_a.py', 'pytest.mark.skip(reason="x")')).toHaveLength(1);
    expect(skipped('tests/test_a.py', 'pytest.mark.xfail')).toHaveLength(1);
    expect(skipped('pkg/a_test.go', 't.Skip("later")')).toHaveLength(1);
  });
  it.each(['const skip = 1;', 'const x = "it.skip(";', '// xit("x")'])('is quiet on %s', (line) => {
    expect(skipped('src/a.test.ts', line)).toHaveLength(0);
  });
});

describe('hard sleep', () => {
  const sleep = only('test-hygiene/hard-sleep');
  it.each([
    'await page.waitForTimeout(500);',
    'time.sleep(1)',
    'Thread.sleep(1000);',
    'await sleep(250);',
    'await delay(250);',
  ])('fires on %s', (line) => {
    expect(sleep('src/a.test.ts', line)).toHaveLength(1);
  });
  it.each(['await page.waitForSelector(".ready");', 'const s = "sleep(1)";', '// sleep(1)'])(
    'is quiet on %s',
    (line) => {
      expect(sleep('src/a.test.ts', line)).toHaveLength(0);
    },
  );
});

describe('page pause', () => {
  const pause = only('test-hygiene/page-pause');
  it.each(['await page.pause();', 'debugger;', 'debugger'])('fires on %s', (line) => {
    expect(pause('src/a.test.ts', line)).toHaveLength(1);
  });
  it.each(['// debugger;', 'const s = "debugger";', 'const debuggerEnabled = true;'])(
    'is quiet on %s',
    (line) => {
      expect(pause('src/a.test.ts', line)).toHaveLength(0);
    },
  );
});

describe('tautological assertion', () => {
  const tautology = only('test-hygiene/tautological-assertion');
  it.each([
    'expect(true).toBe(true);',
    'expect(false).toEqual(false);',
    'assert True',
    'assertTrue(true)',
    'assertFalse(false)',
    'self.assertEqual(1, 1)',
    'assertEqual(value, value)',
    'assert value == value',
  ])('fires on %s', (line) => {
    expect(tautology('src/a.test.ts', line)).toHaveLength(1);
  });
  it.each([
    'expect(true).toBe(false);',
    'expect(isReady).toBe(true);',
    'assert value == other',
    'assertTrue(ready)',
  ])('is quiet on %s', (line) => {
    expect(tautology('src/a.test.ts', line)).toHaveLength(0);
  });
});

describe('empty catch', () => {
  const empty = only('test-hygiene/empty-catch');
  it.each([
    'try { run(); } catch (error) {}',
    'run().catch(() => {});',
    'try:\n  run()\nexcept Exception:\n  pass',
  ])('fires on %s', (line) => {
    expect(empty('src/a.test.ts', line)).toHaveLength(1);
  });
  it.each(['try { run(); } catch (error) { log(error); }', 'run().catch((e) => report(e));'])(
    'is quiet on %s',
    (line) => {
      expect(empty('src/a.test.ts', line)).toHaveLength(0);
    },
  );
});

describe('CI masked failure', () => {
  const masked = only('test-hygiene/ci-masked-failure');
  const ci = (lines: string[]) => masked('.github/workflows/ci.yml', lines.join('\n'));
  it('fires on a check step that cannot fail', () => {
    expect(
      ci([
        'jobs:',
        '  test:',
        '    steps:',
        '      - run: npm test',
        '        continue-on-error: true',
      ]),
    ).toHaveLength(1);
    expect(ci(['jobs:', '  test:', '    steps:', '      - run: npm test || true'])).toHaveLength(1);
    expect(
      ci(['jobs:', '  lint:', '    steps:', '      - run: npm run lint || exit 0']),
    ).toHaveLength(1);
    expect(
      ci(['jobs:', '  test:', '    steps:', '      - run: npm test', '        if: false']),
    ).toHaveLength(1);
  });
  it('is quiet on a matrix conditional and a non-check step', () => {
    expect(
      ci([
        'jobs:',
        '  test:',
        '    steps:',
        '      - run: npm test',
        '        continue-on-error: ${{ matrix.experimental }}',
      ]),
    ).toHaveLength(0);
    expect(
      ci(['jobs:', '  artifacts:', '    steps:', '      - run: upload.sh || true']),
    ).toHaveLength(0);
  });
});

describe('heuristic rules', () => {
  it('are off by default and on when asked for', () => {
    const line = "it('x', () => { run(); });";
    expect(test(line)).not.toContain('test-hygiene/no-assertion');
    expect(rulesAt('src/a.test.ts', line, true)).toContain('test-hygiene/no-assertion');
  });

  it('finds an unawaited promise matcher', () => {
    expect(test('expect(promise).resolves.toBe(true);')).not.toContain(
      'test-hygiene/unawaited-assertion',
    );
    expect(test('expect(promise).resolves.toBe(true);')).toHaveLength(0);
    const files = scan(
      [{ path: 'src/a.test.ts', text: 'expect(promise).resolves.toBe(true);' }],
      true,
    );
    expect(files.findings.map((finding) => finding.ruleId)).toContain(
      'test-hygiene/unawaited-assertion',
    );
  });

  it('is quiet on an awaited promise matcher', () => {
    const files = scan(
      [{ path: 'src/a.test.ts', text: 'await expect(promise).resolves.toBe(true);' }],
      true,
    );
    expect(files.findings.map((finding) => finding.ruleId)).not.toContain(
      'test-hygiene/unawaited-assertion',
    );
  });

  it('finds a brittle selector and leaves a stable one alone', () => {
    const brittle = scan(
      [{ path: 'src/a.test.ts', text: "page.locator('div:nth-child(2) > button');" }],
      true,
    );
    expect(brittle.findings.map((finding) => finding.ruleId)).toContain(
      'test-hygiene/brittle-selector',
    );
    const stable = scan([{ path: 'src/a.test.ts', text: "page.locator('#submit');" }], true);
    expect(stable.findings.map((finding) => finding.ruleId)).not.toContain(
      'test-hygiene/brittle-selector',
    );
  });

  it('finds a check run block whose exit is not propagated', () => {
    const lines = [
      'jobs:',
      '  test:',
      '    steps:',
      '      - run: |',
      '          npm test | tee out',
    ];
    const files = scan([{ path: '.github/workflows/ci.yml', text: lines.join('\n') }], true);
    expect(files.findings.map((finding) => finding.ruleId)).toContain(
      'test-hygiene/ci-unpropagated-exit',
    );
    const guarded = [
      'jobs:',
      '  test:',
      '    steps:',
      '      - run: |',
      '          set -o pipefail',
      '          npm test | tee out',
    ];
    const quiet = scan([{ path: '.github/workflows/ci.yml', text: guarded.join('\n') }], true);
    expect(quiet.findings.map((finding) => finding.ruleId)).not.toContain(
      'test-hygiene/ci-unpropagated-exit',
    );
  });
});

describe('lexing, in every language it reads', () => {
  it('blanks a block comment and a template string in JavaScript', () => {
    expect(test('/* it.only("x") */\nit("ok", () => {});')).toEqual([]);
    expect(test('const s = `debugger`;')).toEqual([]);
    expect(test('const s = `a\ndebugger`;')).toEqual([]);
    expect(test('const s = "a\\"it.only(";')).toEqual([]);
    expect(test('const s = "it.only(')).toEqual([]);
    expect(test('// it.only("x")')).toEqual([]);
    expect(test('/* it.only("x")')).toEqual([]);
  });

  it('blanks Python comments, single strings and triple strings', () => {
    expect(
      rulesAt('tests/test_a.py', '# it.only("x")\ndef test_ok():\n    assert True\n'),
    ).not.toContain('test-hygiene/focused-test');
    expect(
      rulesAt('tests/test_a.py', '"""it.only("x")\nmore"""\ndef test_ok():\n    assert True\n'),
    ).not.toContain('test-hygiene/focused-test');
    expect(rulesAt('tests/test_a.py', 'x = "it.only("\n')).not.toContain(
      'test-hygiene/focused-test',
    );
    expect(rulesAt('tests/test_a.py', 'x = """it.only\n')).not.toContain(
      'test-hygiene/focused-test',
    );
    expect(rulesAt('tests/test_a.py', 'x = """a\\\\bit.only("""\n')).not.toContain(
      'test-hygiene/focused-test',
    );
    expect(rulesAt('tests/test_a.py', 'x = # it.only\n')).not.toContain(
      'test-hygiene/focused-test',
    );
    expect(rulesAt('tests/test_a.py', 'x = # it.only')).not.toContain('test-hygiene/focused-test');
  });

  it('blanks YAML comments and quoted values, and still reads an unquoted key', () => {
    const ci = (lines: string[]) => rulesAt('.github/workflows/ci.yml', lines.join('\n'));
    expect(
      ci([
        'jobs:',
        '  test:',
        '    steps:',
        '      - run: npm test',
        '      # continue-on-error: true',
      ]),
    ).toEqual([]);
    expect(
      ci([
        'jobs:',
        '  test:',
        '    steps:',
        '      - run: npm test',
        '        continue-on-error: "true"',
      ]),
    ).toEqual([]);
    expect(
      ci(['# continue-on-error: true', 'jobs:', '  test:', '    steps:', '      - run: npm test']),
    ).toEqual([]);
    expect(
      ci([
        'jobs:',
        '  test:',
        '    steps:',
        '      - run: npm test',
        '        continue-on-error: true',
      ]),
    ).toContain('test-hygiene/ci-masked-failure');
  });

  it('keeps a selector inside a string but not inside a comment', () => {
    const brittle = (text: string) =>
      scan([{ path: 'src/a.test.ts', text }], true).findings.filter(
        (finding) => finding.ruleId === 'test-hygiene/brittle-selector',
      );
    expect(brittle("page.locator('div:nth-child(2)');")).toHaveLength(1);
    expect(brittle('/* div:nth-child(2) */')).toHaveLength(0);
    expect(brittle('// div:nth-child(2)')).toHaveLength(0);
    expect(brittle("page.locator('//div/div/div/div');")).toHaveLength(1);
    expect(brittle("page.locator('//div');")).toHaveLength(0);
  });

  it('reads a Python selector through the Python comment stripper', () => {
    const result = scan(
      [
        {
          path: 'tests/test_a.py',
          text: "def test_x():\n    page.locator('div:nth-child(2)')\n",
        },
      ],
      true,
    );
    expect(result.findings.map((finding) => finding.ruleId)).toContain(
      'test-hygiene/brittle-selector',
    );
  });

  it('keeps a Python triple-string selector and ignores a Python comment', () => {
    const brittle = (text: string) =>
      scan([{ path: 'tests/test_a.py', text }], true).findings.filter(
        (finding) => finding.ruleId === 'test-hygiene/brittle-selector',
      );
    expect(brittle('x = """div:nth-child(2)"""')).toHaveLength(1);
    expect(brittle('# div:nth-child(2)\n')).toHaveLength(0);
    expect(brittle('# div:nth-child(2)')).toHaveLength(0);
  });
});

describe('the remaining branches', () => {
  it('walks nested paths and refuses an empty one', () => {
    expect(isTestHygienePath('a/b/c.test.ts')).toBe(true);
    expect(isTestHygienePath('src/test/deep/a.ts')).toBe(true);
    expect(isTestHygienePath('src/tests/deep/a.ts')).toBe(true);
    expect(isTestHygienePath('nested/.github/workflows/ci.yml')).toBe(false);
    expect(isTestHygienePath('')).toBe(false);
    expect(isTestHygienePath('src/testing/a.ts')).toBe(false);
  });

  it('does not fire a tautology for two different values', () => {
    expect(test('assertEquals(1, 2)')).toHaveLength(0);
    expect(test('self.assertEqual(one, two)')).toHaveLength(0);
    expect(test('assert one == two')).toHaveLength(0);
    expect(test('expect(true).toBe(false)')).toHaveLength(0);
  });

  it('skips a test declaration with no body and an unclosed body', () => {
    expect(rulesAt('src/a.test.ts', "it('x')", true)).not.toContain('test-hygiene/no-assertion');
    expect(rulesAt('src/a.test.ts', "it('x', () => { run();", true)).not.toContain(
      'test-hygiene/no-assertion',
    );
    expect(rulesAt('src/a.test.ts', "it('x', () => value)", true)).not.toContain(
      'test-hygiene/no-assertion',
    );
    expect(rulesAt('src/a.test.ts', "it('x', () => { if (a) { run(); }", true)).not.toContain(
      'test-hygiene/no-assertion',
    );
    expect(
      rulesAt('src/a.test.ts', "expect(setup).toBe(true);\nit('x', () => { run(); });", true),
    ).toContain('test-hygiene/no-assertion');
    expect(
      rulesAt('src/a.test.ts', "it('x', { retry: 1 }, () => { expect(1).toBe(1); });", true),
    ).not.toContain('test-hygiene/no-assertion');
    expect(
      rulesAt('src/a.test.ts', "it('x', () => { assert.isTrue(ready); });", true),
    ).not.toContain('test-hygiene/no-assertion');
    expect(
      rulesAt('src/a.test.ts', "it('x', () => { expect(1).toBe(1); expect(2).toBe(2); });", true),
    ).not.toContain('test-hygiene/no-assertion');
  });

  it('skips an awaited or returned promise matcher, and an expect without one', () => {
    const run = (text: string) =>
      scan([{ path: 'src/a.test.ts', text }], true).findings.map((finding) => finding.ruleId);
    expect(run('return expect(p).resolves.toBe(1);')).not.toContain(
      'test-hygiene/unawaited-assertion',
    );
    expect(run('expect(value).toBe(1);')).not.toContain('test-hygiene/unawaited-assertion');
  });

  it('separates a check run block from one with no check, no pipe or a guard', () => {
    const ci = (lines: string[]) =>
      scan([{ path: '.github/workflows/ci.yml', text: lines.join('\n') }], true).findings.map(
        (finding) => finding.ruleId,
      );
    expect(
      ci(['jobs:', '  build:', '    steps:', '      - run: |', '          echo hi']),
    ).not.toContain('test-hygiene/ci-unpropagated-exit');
    expect(
      ci(['jobs:', '  test:', '    steps:', '      - run: |', '          npm test']),
    ).not.toContain('test-hygiene/ci-unpropagated-exit');
    expect(
      ci(['jobs:', '  test:', '    steps:', '      - run: |', '          npm test | tee out']),
    ).toContain('test-hygiene/ci-unpropagated-exit');
    expect(
      ci([
        'jobs:',
        '  test:',
        '    steps:',
        '      - run: |',
        '          set -e',
        '          npm test | tee out',
      ]),
    ).not.toContain('test-hygiene/ci-unpropagated-exit');
    expect(
      ci([
        'jobs:',
        '  test:',
        '    steps:',
        '      - run: |',
        '          npm test | tee out',
        '',
        '      - run: echo done',
      ]),
    ).toContain('test-hygiene/ci-unpropagated-exit');
  });

  it('reports an unreadable path the scanner would not otherwise look at', () => {
    const result = scanTestHygiene([], { unreadable: ['src/index.ts'] });
    expect(result.findings).toEqual([]);
    expect(result.truncated).toBe(false);
  });
});

describe('the registry', () => {
  it('enables every deterministic rule and keeps every heuristic off and low', () => {
    for (const rule of Object.values(TEST_HYGIENE_RULES)) {
      if (rule.confidence === 'heuristic') {
        expect(rule.defaultEnabled).toBe(false);
        expect(['low', 'info']).toContain(rule.severity);
      } else {
        expect(rule.defaultEnabled).toBe(true);
      }
      expect(rule.dimension).toBe('test-effectiveness');
      expect(rule.kind).toBe('issue');
    }
  });
});

describe('shape and limits', () => {
  it('parses every finding as a canonical finding with the tool name', () => {
    const findings = scan([
      {
        path: 'src/a.test.ts',
        text: "it.only('x', () => {});\nexpect(true).toBe(true);",
      },
      {
        path: '.github/workflows/ci.yml',
        text: 'jobs:\n  test:\n    steps:\n      - run: npm test || true',
      },
    ]).findings;
    expect(findings.length).toBeGreaterThan(2);
    for (const finding of findings) {
      expect(finding.tool).toBe(TEST_HYGIENE_TOOL);
      expect(CanonicalFindingSchema.parse(finding)).toEqual(finding);
    }
  });

  it('reports a line number and dedupes an identical match', () => {
    const findings = scan([
      {
        path: 'src/a.test.ts',
        text: "it('ok', () => {});\nit.only('x', () => {});\nit.only('x', () => {});",
      },
    ]).findings;
    const focused = findings.filter((finding) => finding.ruleId === 'test-hygiene/focused-test');
    expect(focused).toHaveLength(1);
    expect(focused[0]?.line).toBe(2);
  });

  it('ignores paths that are not test or CI source', () => {
    const result = scan([{ path: 'src/index.ts', text: 'it.only("x", () => {});' }]);
    expect(result.findings).toEqual([]);
    expect(result.filesScanned).toBe(0);
    expect(result.ignored).toBe(1);
  });

  it('stops at the file limit and says so', () => {
    const files = Array.from({ length: MAX_TEST_HYGIENE_FILES + 1 }, (_, index) => ({
      path: `tests/test_${String(index)}.py`,
      text: 'def test_ok():\n    assert True\n',
    }));
    const result = scan(files);
    expect(result.filesScanned).toBe(MAX_TEST_HYGIENE_FILES);
    expect(result.truncated).toBe(true);
  });

  it('reports an oversized file as unreadable and truncates the scan', () => {
    const result = scan([
      { path: 'src/a.test.ts', text: 'x'.repeat(MAX_TEST_HYGIENE_FILE_BYTES + 1) },
    ]);
    expect(result.findings.map((finding) => finding.ruleId)).toContain('test-hygiene/unreadable');
    expect(result.truncated).toBe(true);
  });

  it('reports a caller-declared unreadable path', () => {
    const result = scanTestHygiene([], { unreadable: ['src/a.test.ts'] });
    expect(result.findings[0]?.ruleId).toBe('test-hygiene/unreadable');
    expect(result.truncated).toBe(true);
  });

  it('never copies a credential-shaped line into a finding', () => {
    const credential = ['gh', 'p_', 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8'].join('');
    const result = scan([
      {
        path: 'src/a.test.ts',
        text: `// ${credential}\nit.only('x', () => {});`,
      },
    ]);
    expect(result.findings.length).toBeGreaterThan(0);
    expect(JSON.stringify(result.findings)).not.toContain(credential);
  });
});
