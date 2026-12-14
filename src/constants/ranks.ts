import { RANK_ORDER } from '@/constants/game';
import type { Rank, RankTrialType } from '@/types/hunter';

/** Solo Leveling–style command titles unlocked with each rank. */
export const RANK_TITLES: Record<Rank, string> = {
  E: 'Recruit',
  D: 'Fighter',
  C: 'Hunter',
  B: 'Elite',
  A: 'Commander',
  S: 'Shadow',
};

export function getTitleForRank(rank: Rank): string {
  return RANK_TITLES[rank];
}

/** Soft caps for parent-configured bodyweight benchmarks (age-appropriate). */
export const RANK_BENCHMARK_LIMITS = {
  repsMin: 1,
  repsMax: 50,
  durationSecondsMin: 5,
  durationSecondsMax: 180,
  instructionsMaxChars: 500,
  noteMaxChars: 1000,
} as const;

export type RankRequirementSeed = {
  toRank: Rank;
  minLevel: number;
  trialType: RankTrialType;
  benchmarkValue: number | null;
  benchmarkUnit: string;
  instructions: string;
  sortOrder: number;
};

/**
 * Default ladder for E→S. Parent can edit values in Admin.
 * Targets stay bodyweight / short duration — never weightlifting.
 */
export const DEFAULT_RANK_REQUIREMENTS: RankRequirementSeed[] = [
  {
    toRank: 'D',
    minLevel: 3,
    trialType: 'reps',
    benchmarkValue: 10,
    benchmarkUnit: 'push-ups',
    instructions: 'Complete 10 careful push-ups (knees OK). Show your parent when ready.',
    sortOrder: 1,
  },
  {
    toRank: 'C',
    minLevel: 5,
    trialType: 'duration',
    benchmarkValue: 30,
    benchmarkUnit: 'seconds',
    instructions: 'Hold a plank for 30 seconds with steady form. Rest if you need to.',
    sortOrder: 2,
  },
  {
    toRank: 'B',
    minLevel: 8,
    trialType: 'custom',
    benchmarkValue: null,
    benchmarkUnit: '',
    instructions: 'Show your parent one skill you practiced this week. They decide if you pass.',
    sortOrder: 3,
  },
  {
    toRank: 'A',
    minLevel: 12,
    trialType: 'reps',
    benchmarkValue: 20,
    benchmarkUnit: 'push-ups',
    instructions: 'Complete 20 careful push-ups. Stop if anything hurts sharply.',
    sortOrder: 4,
  },
  {
    toRank: 'S',
    minLevel: 18,
    trialType: 'duration',
    benchmarkValue: 45,
    benchmarkUnit: 'seconds',
    instructions: 'Hold a plank for 45 seconds. Breathe steadily; quality over strain.',
    sortOrder: 5,
  },
];

export function isRank(value: string): value is Rank {
  return (RANK_ORDER as string[]).includes(value);
}

export function rankIndex(rank: Rank): number {
  return RANK_ORDER.indexOf(rank);
}

/** Next rank on the ladder, or null at S. */
export function getNextRank(current: Rank): Rank | null {
  const index = rankIndex(current);
  if (index < 0 || index >= RANK_ORDER.length - 1) {
    return null;
  }
  return RANK_ORDER[index + 1] ?? null;
}

/** True when `candidate` is exactly one step above `current`. */
export function isImmediateNextRank(current: Rank, candidate: Rank): boolean {
  return getNextRank(current) === candidate;
}
