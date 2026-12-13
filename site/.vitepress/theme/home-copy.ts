/** One scene of the product section; `id` names a shot in `site/public/shots/manifest.json`. */
export interface HomeScene {
  id: 'verdict' | 'tests' | 'health';
  title: string;
  line: string;
  alt: string;
}

/** Every string the home page shows. */
export interface HomeCopy {
  kicker: string;
  title: string;
  titleAccent: string;
  lead: string;
  primary: string;
  secondary: string;
  productTitle: string;
  scenes: HomeScene[];
  howTitle: string;
  steps: { title: string; text: string; action: string }[];
  commandsTitle: string;
  honestTitle: string;
  honestLine: string;
  notCovered: string;
  capabilities: string;
  closingTitle: string;
  closingAccent: string;
  github: string;
}

const english: HomeCopy = {
  kicker: 'Open-source test results and release gates, self-hosted',
  title: 'AI writes the code.',
  titleAccent: 'Lupin keeps it shippable.',
  lead: 'It reads every test run, shows what broke and why, and puts retry and quarantine one click away.',
  primary: 'Install Lupin',
  secondary: 'Read the docs',
  productTitle: 'What you see when you open it.',
  scenes: [
    {
      id: 'verdict',
      title: 'Ship or hold, with the reason.',
      line: 'Home opens on the release verdict and what to fix first.',
      alt: 'Lupin’s home: release readiness is No-go because the pass rate of 66.7% is below the 80% floor, 4 gates pass and 2 need review, and Demo Shop is graded F with an Open health button.',
    },
    {
      id: 'tests',
      title: 'The flaky test, by name.',
      line: 'Flips, slow tests and failures per day, with a Quarantine button.',
      alt: 'Lupin’s Tests page for Demo Shop over 14 days: Unstable, because “applies the welcome discount” flipped twice in 3 runs, with a Quarantine button, the slowest test at 700 ms p95, and failed results per day.',
    },
    {
      id: 'health',
      title: 'A grade, from your own scanners.',
      line: 'Each area is graded from a real report, or says Not measured.',
      alt: 'Lupin’s repository health for main: grade F, 49 out of 100, limited by 4 high security findings from gitleaks, ruff, semgrep and trivy; areas with no report say Not measured.',
    },
  ],
  howTitle: 'How it works',
  steps: [
    {
      title: 'Connect',
      text: 'Point it at your repo and CI.',
      action: 'Install',
    },
    {
      title: 'Lupin watches',
      text: 'Every run, flaky test and health signal, as you ship.',
      action: 'What it reads',
    },
    {
      title: 'You decide',
      text: 'One thing first. One click to retry or quarantine.',
      action: 'Gates and quarantine',
    },
  ],
  commandsTitle: 'Three commands.',
  honestTitle: 'It says what it has not measured.',
  honestLine: 'When Lupin has no report for something, it says Not measured instead of guessing.',
  notCovered: 'What Lupin does not cover',
  capabilities: 'What each feature can prove',
  closingTitle: 'Free and open source.',
  closingAccent: 'MIT licensed, on your own machines.',
  github: 'View on GitHub',
};

/** The home copy. */
export function homeCopy(): HomeCopy {
  return english;
}
