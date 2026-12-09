/**
 * App safeguards for a teen hunter (≈13). These are product policy limits,
 * not medical advice. Parents configure within these ceilings.
 */

import { RANK_BENCHMARK_LIMITS } from '@/constants/ranks';

/** Shared bodyweight benchmark ceilings (reuse rank limits). */
export const EXERCISE_BENCHMARK_LIMITS = {
  repsMin: RANK_BENCHMARK_LIMITS.repsMin,
  repsMax: RANK_BENCHMARK_LIMITS.repsMax,
  durationSecondsMin: RANK_BENCHMARK_LIMITS.durationSecondsMin,
  durationSecondsMax: RANK_BENCHMARK_LIMITS.durationSecondsMax,
  /** Absolute ceiling for any custom numeric boss benchmark (non-medical). */
  absoluteMax: 10_000,
} as const;

/** Parent-configurable daily workload caps stored in settings.daily_caps JSON. */
export const WORKLOAD_LIMITS = {
  maxPhysicalQuestsPerDay: { min: 1, max: 8, default: 4 },
  maxExerciseMinutesPerDay: { min: 10, max: 90, default: 45 },
} as const;

export type DailyCaps = {
  maxPhysicalQuestsPerDay: number;
  maxExerciseMinutesPerDay: number;
};

export const DEFAULT_DAILY_CAPS: DailyCaps = {
  maxPhysicalQuestsPerDay: WORKLOAD_LIMITS.maxPhysicalQuestsPerDay.default,
  maxExerciseMinutesPerDay: WORKLOAD_LIMITS.maxExerciseMinutesPerDay.default,
};

/** MVP bodyweight-only catalogue — labels for Admin guidance, not a hard DB enum. */
export const BODYWEIGHT_EXERCISE_CATALOGUE = [
  { key: 'pushups', label: 'Push-ups', unit: 'reps' },
  { key: 'squats', label: 'Bodyweight squats', unit: 'reps' },
  { key: 'plank', label: 'Plank hold', unit: 'seconds' },
  { key: 'walk', label: 'Walk / light jog', unit: 'minutes' },
  { key: 'stretch', label: 'Gentle stretch', unit: 'minutes' },
] as const;

export const SAFETY_COPY = {
  disclaimer:
    'Venture uses parent-set activity safeguards. This is not medical or professional fitness advice.',
  physicalFormTip: 'Move slow and controlled. Stop if anything hurts sharply.',
  restDayHunter:
    'Today is a recovery day. Daily quests stay off so your body can rest. Optional boss or special tasks are never required.',
  restDayAdmin:
    'On the rest weekday, Venture skips daily quest generation. Streaks treat rest as neutral.',
  workloadBlocked:
    'Some physical quests were held back by today’s workload limits. Your parent can adjust caps in Admin.',
  bodyweightOnly:
    'Bodyweight movements only for MVP — no weights, supplements, diets, or extreme endurance.',
  /** Boss/special are optional challenges — outside daily workload caps, never mandatory dailies. */
  optionalChallengeNote:
    'Weekly bosses and special quests are optional. They are not daily assignments and do not use the daily physical workload caps.',
} as const;

export const TEXT_LIMITS = {
  titleMaxChars: 80,
  descriptionMaxChars: 500,
  instructionsMaxChars: RANK_BENCHMARK_LIMITS.instructionsMaxChars,
} as const;

export const REWARD_CAPS = {
  xpMax: 500,
  goldMax: 200,
} as const;
