/**
 * The k6 fixture: a self-contained threshold smoke.
 *
 * It makes no HTTP request. A load run needs a target, and a target inside the job would be a
 * second process the recipe does not declare; what this recording proves is that the runner
 * executes k6, writes its summary and maps the threshold verdict. `k6-execution.ts` covers a
 * real load run against a target the job names.
 */
import { check } from 'k6';

export const options = {
  thresholds: {
    checks: ['rate>0.99'],
  },
};

export default function () {
  check(true, { 'the runtime evaluates a check': (value) => value === true });
}
