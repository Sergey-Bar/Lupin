/// <reference types="vitest/globals" />
import React from 'react';
import { render, screen } from '@testing-library/react';
import type { BranchVerdictPortfolio } from '@lupin/shared-contracts';
import { makeBranchPortfolio, makeBranchVerdict, makeQa, pending } from '../../test-utils.js';
import { BranchPage } from './branch-page.js';

const SHA = 'a'.repeat(40);

function renderPage(portfolio: BranchVerdictPortfolio | Error, commit = SHA) {
  const qa = makeQa({
    getBranchVerdict: vi.fn(async () => {
      if (portfolio instanceof Error) throw portfolio;
      return portfolio;
    }),
  });
  return render(<BranchPage branch="main" commit={commit} qa={qa} />);
}

describe('the branch page', () => {
  it('shows the verdict word, the reason and each changed file', async () => {
    renderPage(makeBranchPortfolio());
    expect(await screen.findByTestId('branch-verdict')).toHaveTextContent('Passed');
    expect(screen.getByTestId('branch-reason')).toHaveTextContent('Every enabled project passed');
    expect(screen.getByText('src/a.ts')).toBeInTheDocument();
    expect(screen.getByText('covered')).toBeInTheDocument();
    expect(screen.getByText('All 2 changed executable lines ran.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open the check run' })).toHaveAttribute(
      'href',
      `/dashboard/branches/main?commit=${SHA}`,
    );
  });

  it('names an unmeasured file, and never draws the project as passed', async () => {
    renderPage(
      makeBranchPortfolio({
        verdict: 'unknown',
        reason: '1 of 1 project has no final answer.',
        projects: [
          makeBranchVerdict({
            verdict: 'unknown',
            reasons: ['1 changed source file has no measured coverage: src/a.ts.'],
            impact: {
              required: true,
              files: [
                {
                  path: 'src/a.ts',
                  status: 'modified',
                  state: 'unknown',
                  changedExecutableLines: 0,
                  coveredLines: 0,
                  tests: [{ id: 'src/a.test.ts', path: 'src/a.test.ts', source: 'named' }],
                  reason: 'The coverage report has no entry for this file.',
                },
              ],
              uncovered: 0,
              unknown: 1,
              ignored: 0,
            },
            github: {
              checkRun: {
                name: 'Lupin: Lupin',
                conclusion: 'failure',
                detailsUrl: '/dashboard/branches/main?commit=' + SHA,
              },
              comment: null,
            },
          }),
        ],
      }),
    );
    expect(await screen.findByTestId('branch-verdict')).toHaveTextContent('Unknown');
    expect(screen.getAllByText('not measured').length).toBeGreaterThan(0);
    expect(screen.getByText('src/a.test.ts')).toBeInTheDocument();
    expect(screen.getByTestId('branch-verdict')).not.toHaveTextContent('Passed');
  });

  it('links the runs behind a failure, and lists every reason after the first', async () => {
    renderPage(
      makeBranchPortfolio({
        verdict: 'failed',
        projects: [
          makeBranchVerdict({
            verdict: 'failed',
            reasons: [
              '2 failing tests on this commit.',
              'Flaky rate 30.0% of 10 tests; the policy allows 5%.',
            ],
            tests: {
              runIds: ['run-1', 'run-2'],
              total: 10,
              failed: 2,
              flaky: 3,
              flakyRate: 30,
              unfinished: 0,
            },
            github: {
              checkRun: {
                name: 'Lupin: Lupin',
                conclusion: 'failure',
                detailsUrl: '/dashboard/branches/main?commit=' + SHA,
              },
              comment: null,
            },
          }),
        ],
      }),
    );
    expect(await screen.findByTestId('branch-verdict')).toHaveTextContent('Failed');
    expect(screen.getByTestId('branch-runs')).toHaveTextContent('2 failed and 3 flaky');
    expect(screen.getByRole('link', { name: 'run-2' })).toHaveAttribute(
      'href',
      '/dashboard/runs/run-2',
    );
    expect(
      screen.getByText('Flaky rate 30.0% of 10 tests; the policy allows 5%.'),
    ).toBeInTheDocument();
  });

  it('says a change carried no measurable file rather than showing an empty table', async () => {
    renderPage(
      makeBranchPortfolio({
        projects: [
          makeBranchVerdict({
            impact: { required: true, files: [], uncovered: 0, unknown: 0, ignored: 0 },
          }),
        ],
      }),
    );
    expect(await screen.findByText('No changed files')).toBeInTheDocument();
  });

  it('shows the policy block to copy when no project has enabled the verdict', async () => {
    renderPage(
      makeBranchPortfolio({
        verdict: 'not_configured',
        reason: 'No enabled project has a branch verdict policy.',
        projects: [],
      }),
    );
    expect(await screen.findByTestId('branch-policy-snippet')).toHaveTextContent('"branchVerdict"');
    expect(screen.getByTestId('branch-policy-snippet')).toHaveTextContent('"enabled": true');
  });

  it('shows a waiting state naming the run that has not finished', async () => {
    renderPage(
      makeBranchPortfolio({
        verdict: 'unknown',
        projects: [
          makeBranchVerdict({
            verdict: 'unknown',
            pending: true,
            reasons: ['1 test run on this commit has not finished.'],
            tests: {
              runIds: ['run-9'],
              total: 4,
              failed: 0,
              flaky: 0,
              flakyRate: 0,
              unfinished: 1,
            },
          }),
        ],
      }),
    );
    expect(await screen.findByTestId('branch-pending')).toHaveTextContent('Waiting on 1 run');
    expect(screen.getByRole('link', { name: 'run-9' })).toHaveAttribute(
      'href',
      '/dashboard/runs/run-9',
    );
  });

  it('reads, and reports a failure instead of an empty verdict', async () => {
    const slow = makeQa({ getBranchVerdict: vi.fn(() => pending<BranchVerdictPortfolio>()) });
    const first = render(<BranchPage branch="main" commit={SHA} qa={slow} />);
    expect(await screen.findByText(/Reading the branch verdict/u)).toBeInTheDocument();
    first.unmount();

    renderPage(new Error('verdicts offline'));
    expect(await screen.findByText('The branch verdict could not be read')).toBeInTheDocument();
    expect(screen.getByText('verdicts offline')).toBeInTheDocument();
  });

  it('asks for a commit rather than requesting one with an empty sha', async () => {
    const qa = makeQa();
    render(<BranchPage branch="main" commit="" qa={qa} />);
    expect(await screen.findByText('Name a commit')).toBeInTheDocument();
    expect(qa.getBranchVerdict).not.toHaveBeenCalled();
  });
});
