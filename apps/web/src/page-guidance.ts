import type { ManifestRoute } from './route-manifest.js';

export interface PageGuidance {
  purpose: string;
  steps: readonly [string, string, string];
  remember: string;
}

/** Teaching copy follows the route manifest, including detail screens. */
export const pageGuidance = {
  now: {
    purpose: 'Start here to see whether the product is better or worse than before, and why.',
    steps: [
      'Read the headline: the score, how it changed, and the sentence that says why.',
      'Open the metric that moved most to see its readings and what was recorded while it moved.',
      'Follow a pull request or a run to the change itself.',
    ],
    remember:
      'A metric that was not measured, or has nothing earlier to compare with, is not a metric that held steady.',
  },
  briefing: {
    purpose: 'Catch up on what happened while you were away, every line cited.',
    steps: [
      'Read the shape and the one-sentence summary at the top.',
      'Go through the sections: what shipped, what got riskier, how quality moved, and what needs a decision.',
      'Open a line to act on it, or its Read from fold to see where the number came from.',
    ],
    remember:
      'A window where nothing happened says so once. Word it for me asks the configured model; a wording that uses a number the lines do not state is thrown away.',
  },
  metric: {
    purpose:
      'See one metric of the dashboard in detail: its readings, what moved it, and where to act.',
    steps: [
      'Read the value and how far it moved from the start of the window.',
      'Look at what was recorded while it moved. A run listed as possible is a candidate, not the cause.',
      'Open a page under Go deeper to work on it.',
    ],
    remember:
      'The cause is named only when a commit was recorded. Otherwise it says it is unknown.',
  },
  quality: {
    purpose:
      'Read the six-dimension Quality Index: one composite, its confidence, the drivers that moved it and the next action.',
    steps: [
      'Read the composite and the confidence beside it; a low confidence means this install measured less this window.',
      'Look at What moved it: the positive and negative readings with the most effect.',
      'Open a dimension to see the readings, their sources and their windows.',
    ],
    remember:
      'A dimension this install could not measure says unknown. It is never drawn as a zero or as a pass.',
  },
  'quality-dimension': {
    purpose: 'See the readings behind one Quality Index dimension and where each value came from.',
    steps: [
      'Read the dimension score, its confidence and its change against the previous window.',
      'Check each reading: the value, the source and the window it covers.',
      'Go back to the index and act on the reading with the largest expected gain.',
    ],
    remember: 'A reading with no value is not a zero; it is evidence the window did not carry yet.',
  },
  portfolio: {
    purpose: 'Compare the repositories you work on and choose one to investigate.',
    steps: [
      'Find your repository.',
      'Read its grade and the reason behind it.',
      'Open its details to inspect the limiting findings.',
    ],
    remember: 'Compare measured dimensions. An incomplete grade is not a clean bill of health.',
  },
  dashboard: {
    purpose: 'Understand the quality picture for one project.',
    steps: [
      'Confirm which project you are viewing.',
      'Look for failures and unmeasured areas.',
      'Open a finding or run to see its source.',
    ],
    remember: 'A summary is a starting point. The linked evidence explains the result.',
  },
  'repo-health': {
    purpose: 'Find what limits a repository’s health grade.',
    steps: [
      'Read the grade and its limiter.',
      'Inspect the affected dimension.',
      'Review its findings and source reports.',
    ],
    remember: 'An unmeasured dimension is missing information, not a zero or a pass.',
  },
  'repo-360': {
    purpose: 'Read the available quality signals for one repository together.',
    steps: [
      'Confirm the repository and scope.',
      'Identify weak or missing signals.',
      'Follow a signal to its underlying evidence.',
    ],
    remember: 'Different signals describe different parts of quality; read their context.',
  },
  runs: {
    purpose: 'Find a test run and understand what happened.',
    steps: [
      'Choose the run you want to inspect.',
      'Read its phase and outcome.',
      'Open the run for tests, retries and artifacts.',
    ],
    remember: 'Phase tells you where the run is. Outcome tells you what happened.',
  },
  'run-detail': {
    purpose: 'Investigate one run using its tests and retained evidence.',
    steps: [
      'Check the run’s identity and outcome.',
      'Inspect failed or retried tests.',
      'Read the artifacts and quality-gate verdict.',
    ],
    remember: 'A retry that passes can still produce a flaky test status.',
  },
  campaign: {
    purpose: 'Read one “run everything” answer, suite by suite.',
    steps: [
      'Read the one verdict and its reason.',
      'Failed suites are first: open a run for its evidence.',
      'Retry failed starts only the suites that failed.',
    ],
    remember: 'A suite with no run is unknown, never passed.',
  },
  'branch-verdict': {
    purpose: 'Read whether one commit can merge, and the evidence behind that answer.',
    steps: [
      'Read the aggregate verdict and its sentence.',
      'Open the gate, test and impact facts for each project.',
      'Follow an unmeasured file to the coverage upload that should have named it.',
    ],
    remember: 'A changed source file with no coverage entry is unknown, never passed.',
  },
  runner: {
    purpose: 'Choose a tool and prepare the work you want it to run.',
    steps: [
      'Choose the tool or capability.',
      'Read its requirements and enter the target.',
      'Launch it and inspect the resulting output.',
    ],
    remember: 'A tool being listed does not mean it is configured on this installation.',
  },
  insights: {
    purpose: 'Find recurring test problems instead of treating each failure alone.',
    steps: [
      'Choose the project and scope.',
      'Look for repeated failures or unstable tests.',
      'Open the history or evidence behind the pattern.',
    ],
    remember: 'A pattern is useful when you can trace it back to individual runs.',
  },
  'tests-health': {
    purpose: 'See which tests are flaky, new failures, always failing, slow or regressed, and why.',
    steps: [
      'Read the tag counts first: they say how broad the problem is.',
      'Open a row and check the reason and the date the tag began.',
      'Check the rules below the table: they are the thresholds this workspace measured against.',
    ],
    remember:
      'A tag is evidence, not a verdict. A test with no tag still has its history in Test History.',
  },
  'tests-desk': {
    purpose:
      'See the manual cases, which requirements they cover, and what a release plan still lacks.',
    steps: [
      'Read the gaps line first: a requirement with no case and a case with no result are the work.',
      'Open a requirement to see its cases and the automated test each case is linked to.',
      'Check the plans and exploratory sessions to see what a release actually ran.',
    ],
    remember:
      'A requirement with no case is not covered because nobody wrote the case yet, not because it passed.',
  },
  'tests-case': {
    purpose:
      'Read one manual case: its steps, the automated test it is linked to, and every version.',
    steps: [
      'Read the steps in order; a step without an expectation is only an action.',
      'Check the automated tests: a case with none is manual only.',
      'Read the history before changing the case: every version is what a run actually executed.',
    ],
    remember: 'Deleting a case keeps its history; it does not erase what was run.',
  },
  'tests-plan': {
    purpose: 'Execute a manual test plan and record each case outcome.',
    steps: [
      'Start a run before recording anything; a result belongs to a run.',
      'Record pass, fail, blocked or skip per case, and correct a mistake by recording again.',
      'Read the run status when every case has been recorded.',
    ],
    remember:
      'A recorded result is evidence: recording again updates it, it does not duplicate it.',
  },
  'tests-performance': {
    purpose:
      'Read each test duration distribution and see which tests regressed against their own past.',
    steps: [
      'Start with p95: it is the tail a person feels, not the median.',
      'Compare the previous p95 and the change ratio before acting on a regression.',
      'Read "needs more samples" as an honest gap, not as a pass.',
    ],
    remember:
      'A slow test is not a regression; a regression is the same test getting slower than its own last window.',
  },
  'tests-api-quality': {
    purpose:
      'Read the assertion pass rate and response time of each API collection recipe that ran.',
    steps: [
      'Compare the pass rate, not only the run count: one collection can pass every run and fail an assertion.',
      'Read p95 for the tail a consumer feels, and the last-run date for whether the reading is current.',
      'A missing collection did not run in the window; it is not a passing one.',
    ],
    remember:
      'Assertion pass rate is not run pass rate, and neither is a schema-compatibility promise.',
  },
  'tests-accessibility': {
    purpose: 'Read the open accessibility findings by severity, rule and page.',
    steps: [
      'Start with the critical and high totals; they are the findings the grade counts against the project.',
      'Open a rule to see the pages and whether the finding is open, accepted or suppressed.',
      'A suppression past its expiry is counted as open here, the same as in the grade.',
    ],
    remember: 'A page with no finding was not scanned, which is not the same as a clean page.',
  },
  alerts: {
    purpose: 'Add a threshold on the Quality Index and read the transitions it produced.',
    steps: [
      'Name the rule and choose above or below with a threshold on the composite.',
      'Read transitions, not samples: a rule fires once on a crossing and resolves once back.',
      'A re-run of the nightly job on the same day is the same transition, not a second alert.',
    ],
    remember: 'An alert is about crossing a line, not about a single bad reading.',
  },
  dashboards: {
    purpose: 'Open a saved dashboard, or see the dashboards this workspace holds.',
    steps: [
      'Read the widget count before opening one; a dashboard with no widget is still being edited.',
      'Open a dashboard to see its widgets and the metric each one names.',
      'A dashboard is saved per workspace, so a teammate sees the same list.',
    ],
    remember: 'A widget names a metric; it does not hold a copy of the metric value.',
  },
  'dashboard-view': {
    purpose: 'Read one saved dashboard widget by widget.',
    steps: [
      'Read a markdown widget as the note it is.',
      'Follow a metric widget to the metric page for the value and its evidence.',
      'A widget with no metric is a draft; it is not a zero value.',
    ],
    remember: 'A dashboard with no widget is empty, not broken.',
  },
  analytics: {
    purpose: 'See how test quality changes over time.',
    steps: [
      'Choose a relevant time range.',
      'Compare rates and volumes together.',
      'Investigate the runs behind a change.',
    ],
    remember: 'A percentage based on a small sample can change sharply.',
  },
  quarantine: {
    purpose: 'Review proposals to exclude known-unstable tests from consideration.',
    steps: [
      'Read the test and the recorded reason.',
      'Review the evidence before deciding.',
      'Record the resolution and check the final state.',
    ],
    remember:
      'Pending entries still count. A rejection is final; an approved entry stays until it is released, by hand or after a clean streak.',
  },
  'test-history': {
    purpose: 'Follow the same test across its recorded runs.',
    steps: [
      'Confirm the test identity.',
      'Compare failures, passes and retries.',
      'Open a run that explains the change.',
    ],
    remember: 'A test’s history gives context that its latest result alone cannot.',
  },
  delivery: {
    purpose: 'Understand delivery performance using deployments and pull-request flow.',
    steps: [
      'Confirm the project and reporting window.',
      'Read each metric with its sample size.',
      'Investigate the deployments or changes behind it.',
    ],
    remember: 'Missing deployment data limits what delivery metrics can tell you.',
  },
  'ai-code': {
    purpose: 'Review attributed AI-written changes and their measured outcomes.',
    steps: [
      'Read attribution and confidence.',
      'Compare outcomes for the available changes.',
      'Check the evidence before drawing conclusions.',
    ],
    remember: 'Attribution is a signal with confidence, not proof of who wrote every line.',
  },
  agents: {
    purpose: 'Inspect the eval, runtime and configuration evidence available for agents.',
    steps: [
      'Choose the project and signal.',
      'Read failures, regressions or budget results.',
      'Inspect the source evidence and policy.',
    ],
    remember: 'These signals are opt-in; an absent signal was not necessarily measured.',
  },
  score: {
    purpose: 'Understand the components behind a project’s quality score.',
    steps: [
      'Read the overall score.',
      'Find the weakest measured component.',
      'Open the evidence that explains it.',
    ],
    remember: 'Use the component evidence to choose the next improvement.',
  },
  gaps: {
    purpose: 'Identify areas where automation coverage may be missing.',
    steps: [
      'Review the reported gaps.',
      'Inspect the context for each gap.',
      'Choose what needs additional test coverage.',
    ],
    remember: 'A gap is a prompt to investigate, not proof that a test is useful or sufficient.',
  },
  hollow: {
    purpose: 'Inspect tests flagged for weak or missing assertions.',
    steps: [
      'Choose a reported test.',
      'Read why it was flagged.',
      'Review its assertions before changing it.',
    ],
    remember: 'A passing test can still fail to verify meaningful behavior.',
  },
  flaky: {
    purpose: 'Investigate tests whose outcomes vary or require retries.',
    steps: [
      'Find an unstable test.',
      'Compare its recorded attempts.',
      'Use the failure evidence to plan a fix.',
    ],
    remember: 'Passing on retry preserves the earlier failure as part of the evidence.',
  },
  structure: {
    purpose: 'Review structural findings about the project’s tests.',
    steps: [
      'Read the finding category.',
      'Inspect its location and explanation.',
      'Decide whether the structure needs changing.',
    ],
    remember: 'Review each finding in the context of the repository.',
  },
  map: {
    purpose: 'Find where a capability lives in the platform.',
    steps: [
      'Choose the area you need.',
      'Read the available capabilities.',
      'Open the relevant tool or page.',
    ],
    remember: 'Use Capabilities to check what this installation can actually execute.',
  },
  health: {
    purpose: 'Check which capabilities are available on this installation.',
    steps: [
      'Find the capability you need.',
      'Read its current status and requirements.',
      'Resolve missing setup before expecting a result.',
    ],
    remember: 'Not configured is different from a failed test.',
  },
  'supply-chain': {
    purpose: 'Inspect evidence about dependencies and software supply-chain controls.',
    steps: [
      'Choose the repository.',
      'Review the supplied reports and findings.',
      'Inspect a finding’s source before acting.',
    ],
    remember: 'No uploaded report means no measurement for that signal.',
  },
  toolbox: {
    purpose: 'Discover the tools available for different kinds of quality checks.',
    steps: [
      'Find the kind of check you need.',
      'Read the tool’s requirements.',
      'Open its runner or documentation.',
    ],
    remember: 'Choose a tool based on the question you want to answer.',
  },
  access: {
    purpose: 'Manage how people, devices and CI connect to the installation.',
    steps: [
      'Identify who or what needs access.',
      'Choose the appropriate role or pairing flow.',
      'Check the resulting access and keep credentials private.',
    ],
    remember: 'Access changes require the appropriate role. Use the smallest role needed.',
  },
  members: {
    purpose: 'See who signed in with single sign-on, and set what each person may do here.',
    steps: [
      'Find the person by name or email.',
      'Choose their role, or disable them to sign them out everywhere at once.',
      'Remove someone who should no longer have a role in this workspace.',
    ],
    remember:
      'The last admin cannot be demoted or removed, and a role map in your identity provider applies again at the next sign-in.',
  },
  audit: {
    purpose: 'Check that the audit trail is intact, read recent decisions, and export it.',
    steps: [
      'Read whether the chain is intact, and which rows are not.',
      'Scan the newest events: who did what, and from where.',
      'Export NDJSON or CSV, and keep the head hash beside the export.',
    ],
    remember:
      'The trail cannot be edited. A recorded head is what proves later it was not rewritten.',
  },
  deployment: {
    purpose: 'Understand the active deployment profile and its next setup steps.',
    steps: [
      'Read the current profile.',
      'Check how users reach and sign in to the installation.',
      'Follow the setup guidance for the intended audience.',
    ],
    remember:
      'The deployment profile controls access defaults; read them before changing profiles.',
  },
  reports: {
    purpose: 'Deliver a short quality summary on a schedule.',
    steps: [
      'Choose a delivery channel.',
      'Set the schedule and timezone.',
      'Send a test and inspect delivery history.',
    ],
    remember: 'Channel management needs admin access; scheduling needs operator access.',
  },
  prs: {
    purpose: 'See every open pull request across your repositories and decide what to do next.',
    steps: [
      'Pick a pull request: the pane beside the list shows what stands in the way and what to do.',
      'Use the counts on the filters (Ready, Blocked, Waiting) to see only one kind.',
      'Merge or update a branch from the pane, or open the pull request on GitHub from its title.',
    ],
    remember:
      'A pull request GitHub has not said it can merge is Waiting, never Ready. The list is as fresh as the last sync.',
  },
  'pr-risk': {
    purpose: 'See how risky one pull request is, and exactly why.',
    steps: [
      'Read the band: the level, and the factor worth the most points.',
      'Check each factor beside its points; the score is their sum.',
      'Look at what was not measured: it keeps a change from ever reading low.',
    ],
    remember:
      'The risk is the one assessed at a head commit. A newer push is not assessed until the gate runs on it again.',
  },
  issues: {
    purpose: 'See open issues across your repositories and find the ones nobody has triaged.',
    steps: [
      'Pick an issue: the pane beside the list shows who owns it and what has been said.',
      'Choose the No label or assignee filter to list only the ones nobody has triaged.',
      'Label, assign or close it from the pane, or open it on GitHub from its title.',
    ],
    remember: 'Pull requests are not listed here. Closed issues appear under the Closed filter.',
  },
  repos: {
    purpose: 'Check the health of every repository and turn on the sync for the ones not yet read.',
    steps: [
      'Start at the top: repositories are listed worst first, and the pane shows every finding.',
      'Turn on sync for a repository that is Not graded.',
      'Follow a finding to the pull requests or issues it counts, or open Details for the full page.',
    ],
    remember: 'Not graded means not read. It is never a good grade.',
  },
  'repo-detail': {
    purpose: 'Understand why a repository has the grade it has, and what is open in it.',
    steps: [
      'Read the score and its grade.',
      'Work down the findings, worst first. Each one names what it counted.',
      'Open the repository’s pull requests or issues from the header.',
    ],
    remember:
      'A note is something the token could not read. It is not counted for or against the repository.',
  },
  pair: {
    purpose: 'Connect this device using the installation’s pairing flow.',
    steps: [
      'Confirm you are connecting to the intended installation.',
      'Follow the pairing instructions shown.',
      'Check that the device has the intended access.',
    ],
    remember: 'Pair only devices you intend to authorize.',
  },
  'settings-appearance': {
    purpose: 'Make the product quieter and easier to read, the way that suits you.',
    steps: [
      'Choose a theme: dark, light, or whatever the system uses.',
      'Choose compact density to fit more on each screen.',
      'Reduce motion if movement is distracting.',
    ],
    remember: 'These settings are kept in this browser, so each device can read the way it needs.',
  },
  'settings-reports': {
    purpose: 'Decide who a report is for, how detailed it is, and where it is sent.',
    steps: [
      'Add a channel: the in-app inbox, a chat platform, or email.',
      'Schedule a report and choose its audience and how much detail it carries.',
      'Check the history to confirm it arrived.',
    ],
    remember: 'A daily report covers the last day; a weekly report covers the last seven.',
  },
  'settings-access': {
    purpose: 'Issue and revoke the access tokens and paired devices that reach this install.',
    steps: [
      'Issue a token with the least role that does the job.',
      'Copy it once: it is shown only when it is created.',
      'Revoke a token the moment it is no longer needed.',
    ],
    remember: 'A token carries a role, and a role is the most it can ever do.',
  },
  'settings-members': {
    purpose: 'See who has signed in and decide what each person may do here.',
    steps: [
      'Find the person; they appear the first time they sign in.',
      'Set their role to the least that does the job.',
      'Disable or remove anyone who should no longer have access.',
    ],
    remember: 'A role here is this workspace only, not every workspace.',
  },
  'settings-audit': {
    purpose: 'Read the tamper-evident record of every decision, and confirm the chain is intact.',
    steps: [
      'Read the verdict: whether every row still matches its hash.',
      'Scan the newest events for anything unexpected.',
      'Export the trail, and keep the head hash with it.',
    ],
    remember: 'The head hash proves later that the trail was not rewritten from that point.',
  },
  'settings-deployment': {
    purpose: 'See what this install is for, how it lets people in, and how to change it.',
    steps: [
      'Read the current profile and what it turns on.',
      'Check the access-control mode and how people sign in.',
      'Follow the shown command to change the profile; your data is kept.',
    ],
    remember: 'The profile is changed from the install folder, not from this page.',
  },
  setup: {
    purpose: 'Go from an empty install to your first run, one step at a time.',
    steps: [
      'Connect the repository you want analysed.',
      'Optionally connect an AI provider and choose where reports go.',
      'Invite your team, then run your first check.',
    ],
    remember: 'Skip anything; the dashboard keeps a checklist of what is left.',
  },
  'settings-projects': {
    purpose: 'Connect, rename, re-scan and remove the repositories Lupin analyses.',
    steps: [
      'Connect a folder on this machine or a git repository.',
      'Re-scan after you change a package manifest.',
      'Replace a private repository’s token when it expires.',
    ],
    remember: 'Deleting a project deletes its history, and asks you to type its name first.',
  },
  'settings-quality-gates': {
    purpose: 'Decide what pass rate a run needs to count as passing.',
    steps: [
      'Read each gate’s rule in words beside its number.',
      'Change a threshold and save it.',
      'Add a gate for a stricter release check.',
    ],
    remember: 'The default gate cannot be removed: every evaluation falls back to it.',
  },
  'settings-ai': {
    purpose: 'Connect the model behind chat, test proposals and evals.',
    steps: [
      'Enter a gateway address and API key, or a local Ollama address.',
      'Press Test connection to check it answers.',
      'Save; it applies without a restart.',
    ],
    remember: 'A field set by an environment variable is locked here and says which variable.',
  },
  'settings-integrations': {
    purpose: 'Connect GitHub, Slack and webhooks.',
    steps: [
      'Set a GitHub Enterprise address only if you do not use github.com.',
      'Paste the secrets each service gave you.',
      'Test, then save.',
    ],
    remember: 'A saved secret is never shown again, only its last four characters.',
  },
  'settings-identity': {
    purpose: 'Set up single sign-on and decide who gets which role.',
    steps: [
      'Edit the provider and role rules, and save them as a draft.',
      'Press Test sign-in and sign in through your provider.',
      'Apply, once the test shows you are still an admin.',
    ],
    remember: 'A change that would remove your own admin access is refused.',
  },
  'settings-marketplace': {
    purpose: 'Read the signed plugin and recipe catalog this install carries.',
    steps: [
      'Check the signature badge and catalog digest: both say which catalog this is.',
      'Read each plugin permission before installing a recipe that uses it.',
      'Copy the install command and run it in the project; it verifies the same signature.',
    ],
    remember:
      'The screen only reads the catalog; installing is the CLI command, which records the catalog digest.',
  },
  'settings-sessions': {
    purpose: 'Decide how long people stay signed in and how long records are kept.',
    steps: [
      'Set how long a sign-in lasts.',
      'Set how long expired sessions and live-event replay are kept.',
      'Save; retention applies at the next clean-up.',
    ],
    remember: 'Each value applies at the next sign-in, event or clean-up; no restart is needed.',
  },
  'for-persona': {
    purpose: "Read Home as one persona: the same page, with that person's order and shortcuts.",
    steps: [
      'Pick the persona that matches the work in front of you; the choice is kept per browser.',
      'Read what needs you in that order; something broken still outranks something to watch.',
      'Open a shortcut to the page that persona lives in.',
    ],
    remember: 'A persona changes the order and the shortcuts, never what the API returns.',
  },
} satisfies Record<ManifestRoute['id'], PageGuidance>;
