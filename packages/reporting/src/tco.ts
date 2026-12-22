/**
 * Total cost of ownership for a Lupin installation (plan E4 / P7).
 *
 * The calculator compares a self-hosted deployment with a managed plan using only the
 * numbers the operator supplies; it has no built-in market prices, because an invented
 * price is a claim about a vendor nobody measured. Every input is a monthly quantity or a
 * USD unit price.
 */
export interface TcoInputs {
  /** Test executions per month across every project. */
  executionsPerMonth: number;
  /** Runner minutes consumed by one execution (queueing excluded). */
  minutesPerExecution: number;
  /** USD per runner-minute, including the host's electricity or reserved instance. */
  runnerMinuteUsd: number;
  /** Artifact and evidence storage in GB. */
  storageGb: number;
  /** USD per GB-month of storage. */
  storageGbMonthUsd: number;
  /** Seats that need access to the workspace. */
  seats: number;
  /** AI tokens consumed per month. */
  aiTokensPerMonth: number;
  /** USD per one million AI tokens. */
  aiUsdPerMillionTokens: number;
  /** Fixed monthly infrastructure cost of a self-hosted install (database, network). */
  fixedMonthlyUsd: number;
  /** Managed price per seat per month. */
  managedPerSeatUsd: number;
  /** Managed price per test execution. */
  managedPerExecutionUsd: number;
}

export interface TcoBreakdown {
  selfHosted: {
    computeUsd: number;
    storageUsd: number;
    aiUsd: number;
    fixedUsd: number;
    totalUsd: number;
  };
  managed: {
    seatsUsd: number;
    executionsUsd: number;
    totalUsd: number;
  };
  /** The cheaper option, or `equal` when both totals match to the cent. */
  cheaper: 'self-hosted' | 'managed' | 'equal';
  monthlyDifferenceUsd: number;
  annualDifferenceUsd: number;
  inputs: TcoInputs;
}

const CENTS = (value: number): number => Math.round(value * 100) / 100;

function assertNonNegative(name: string, value: number): void {
  if (!Number.isFinite(value) || value < 0) {
    throw new Error(`${name} must be a finite non-negative number`);
  }
}

function assertInputs(inputs: TcoInputs): void {
  for (const key of [
    'executionsPerMonth',
    'minutesPerExecution',
    'runnerMinuteUsd',
    'storageGb',
    'storageGbMonthUsd',
    'seats',
    'aiTokensPerMonth',
    'aiUsdPerMillionTokens',
    'fixedMonthlyUsd',
    'managedPerSeatUsd',
    'managedPerExecutionUsd',
  ] as const) {
    assertNonNegative(key, inputs[key]);
  }
}

function selfHostedTotal(inputs: TcoInputs): TcoBreakdown['selfHosted'] {
  const computeUsd =
    inputs.executionsPerMonth * inputs.minutesPerExecution * inputs.runnerMinuteUsd;
  const storageUsd = inputs.storageGb * inputs.storageGbMonthUsd;
  const aiUsd = (inputs.aiTokensPerMonth / 1_000_000) * inputs.aiUsdPerMillionTokens;
  const fixedUsd = inputs.fixedMonthlyUsd;
  return {
    computeUsd: CENTS(computeUsd),
    storageUsd: CENTS(storageUsd),
    aiUsd: CENTS(aiUsd),
    fixedUsd: CENTS(fixedUsd),
    totalUsd: CENTS(computeUsd + storageUsd + aiUsd + fixedUsd),
  };
}

function managedTotal(inputs: TcoInputs): TcoBreakdown['managed'] {
  const seatsUsd = inputs.seats * inputs.managedPerSeatUsd;
  const executionsUsd = inputs.executionsPerMonth * inputs.managedPerExecutionUsd;
  return {
    seatsUsd: CENTS(seatsUsd),
    executionsUsd: CENTS(executionsUsd),
    totalUsd: CENTS(seatsUsd + executionsUsd),
  };
}

export function computeTco(inputs: TcoInputs): TcoBreakdown {
  assertInputs(inputs);
  const selfHosted = selfHostedTotal(inputs);
  const managed = managedTotal(inputs);
  const difference = CENTS(selfHosted.totalUsd - managed.totalUsd);
  const cheaper = difference < 0 ? 'self-hosted' : difference > 0 ? 'managed' : 'equal';
  return {
    selfHosted,
    managed,
    cheaper,
    monthlyDifferenceUsd: Math.abs(difference),
    annualDifferenceUsd: CENTS(Math.abs(difference) * 12),
    inputs: { ...inputs },
  };
}
