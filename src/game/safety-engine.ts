import type { SQLiteDatabase, SQLiteRunResult } from 'expo-sqlite';

import {
  DEFAULT_DAILY_CAPS,
  EXERCISE_BENCHMARK_LIMITS,
  REWARD_CAPS,
  TEXT_LIMITS,
  WORKLOAD_LIMITS,
  type DailyCaps,
} from '@/constants/safety';
import { getRestDaySetting } from '@/game/daily-rollover-engine';
import { parseQuestPayout } from '@/game/progression-engine';
import type { QuestCategory } from '@/types/hunter';
import { getLocalDateString, getLocalIsoWeekday } from '@/utils/local-date';

export type SafetyEngineErrorCode =
  | 'invalid_caps'
  | 'invalid_input'
  | 'template_not_found'
  | 'unsafe_benchmark'
  | 'unsafe_rewards'
  | 'unsafe_workload';

export type SafetyEngineError = {
  ok: false;
  code: SafetyEngineErrorCode;
  message: string;
};

function err(code: SafetyEngineErrorCode, message: string): SafetyEngineError {
  return { ok: false, code, message };
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function clampInt(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.floor(value)));
}

/**
 * Parse settings.daily_caps JSON into validated DailyCaps.
 * Unknown / invalid shapes fall back to defaults (never throw).
 */
export function parseDailyCaps(raw: string | null | undefined): DailyCaps {
  if (raw == null || raw.trim() === '') {
    return { ...DEFAULT_DAILY_CAPS };
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed == null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ...DEFAULT_DAILY_CAPS };
    }
    const obj = parsed as Record<string, unknown>;
    const physical = obj.maxPhysicalQuestsPerDay;
    const minutes = obj.maxExerciseMinutesPerDay;
    return {
      maxPhysicalQuestsPerDay: isNonNegativeInteger(physical)
        ? clampInt(
            physical,
            WORKLOAD_LIMITS.maxPhysicalQuestsPerDay.min,
            WORKLOAD_LIMITS.maxPhysicalQuestsPerDay.max
          )
        : DEFAULT_DAILY_CAPS.maxPhysicalQuestsPerDay,
      maxExerciseMinutesPerDay: isNonNegativeInteger(minutes)
        ? clampInt(
            minutes,
            WORKLOAD_LIMITS.maxExerciseMinutesPerDay.min,
            WORKLOAD_LIMITS.maxExerciseMinutesPerDay.max
          )
        : DEFAULT_DAILY_CAPS.maxExerciseMinutesPerDay,
    };
  } catch {
    return { ...DEFAULT_DAILY_CAPS };
  }
}

/** Strict validation for Admin saves (rejects instead of clamping). */
export function validateDailyCapsInput(input: {
  maxPhysicalQuestsPerDay: number;
  maxExerciseMinutesPerDay: number;
}): { ok: true; caps: DailyCaps } | SafetyEngineError {
  const { maxPhysicalQuestsPerDay, maxExerciseMinutesPerDay } = input;
  if (
    !Number.isInteger(maxPhysicalQuestsPerDay) ||
    maxPhysicalQuestsPerDay < WORKLOAD_LIMITS.maxPhysicalQuestsPerDay.min ||
    maxPhysicalQuestsPerDay > WORKLOAD_LIMITS.maxPhysicalQuestsPerDay.max
  ) {
    return err(
      'invalid_caps',
      `Physical quests/day must be ${WORKLOAD_LIMITS.maxPhysicalQuestsPerDay.min}–${WORKLOAD_LIMITS.maxPhysicalQuestsPerDay.max}`
    );
  }
  if (
    !Number.isInteger(maxExerciseMinutesPerDay) ||
    maxExerciseMinutesPerDay < WORKLOAD_LIMITS.maxExerciseMinutesPerDay.min ||
    maxExerciseMinutesPerDay > WORKLOAD_LIMITS.maxExerciseMinutesPerDay.max
  ) {
    return err(
      'invalid_caps',
      `Exercise minutes/day must be ${WORKLOAD_LIMITS.maxExerciseMinutesPerDay.min}–${WORKLOAD_LIMITS.maxExerciseMinutesPerDay.max}`
    );
  }
  return {
    ok: true,
    caps: { maxPhysicalQuestsPerDay, maxExerciseMinutesPerDay },
  };
}

export async function getDailyCaps(db: SQLiteDatabase): Promise<DailyCaps> {
  const row = await db.getFirstAsync<{ daily_caps: string }>(
    `SELECT daily_caps FROM settings WHERE id = 1`
  );
  return parseDailyCaps(row?.daily_caps);
}

export async function setDailyCaps(
  db: SQLiteDatabase,
  input: { maxPhysicalQuestsPerDay: number; maxExerciseMinutesPerDay: number }
): Promise<{ ok: true; kind: 'updated'; caps: DailyCaps } | SafetyEngineError> {
  const validated = validateDailyCapsInput(input);
  if (!validated.ok) return validated;

  const result: SQLiteRunResult = await db.runAsync(
    `UPDATE settings SET daily_caps = ? WHERE id = 1`,
    JSON.stringify(validated.caps)
  );
  if (result.changes === 0) {
    return err('invalid_input', 'Settings row missing');
  }
  return { ok: true, kind: 'updated', caps: validated.caps };
}

export async function isRestDay(
  db: SQLiteDatabase,
  date: string = getLocalDateString()
): Promise<boolean> {
  const restDay = await getRestDaySetting(db);
  return getLocalIsoWeekday(date) === restDay;
}

export type WorkloadTemplate = {
  id: number;
  category: string;
  timerSeconds: number | null;
};

export type WorkloadSelection = {
  selected: WorkloadTemplate[];
  deferredPhysical: WorkloadTemplate[];
  physicalSelected: number;
  exerciseMinutesSelected: number;
};

function estimatedMinutes(timerSeconds: number | null): number {
  if (timerSeconds == null || timerSeconds <= 0) return 0;
  return Math.ceil(timerSeconds / 60);
}

/**
 * Choose which active templates may become today's instances under workload caps.
 * Non-physical templates always pass. Physical ones are limited by count + duration.
 * Existing instances for the day are not removed — callers only INSERT missing ones.
 */
export function selectTemplatesWithinWorkload(
  templates: WorkloadTemplate[],
  caps: DailyCaps,
  alreadyAssignedPhysical: { count: number; minutes: number } = {
    count: 0,
    minutes: 0,
  }
): WorkloadSelection {
  const selected: WorkloadTemplate[] = [];
  const deferredPhysical: WorkloadTemplate[] = [];
  let physicalSelected = alreadyAssignedPhysical.count;
  let exerciseMinutesSelected = alreadyAssignedPhysical.minutes;

  for (const template of templates) {
    if (template.category !== 'physical') {
      selected.push(template);
      continue;
    }

    const minutes = estimatedMinutes(template.timerSeconds);
    const nextCount = physicalSelected + 1;
    const nextMinutes = exerciseMinutesSelected + minutes;

    if (
      nextCount > caps.maxPhysicalQuestsPerDay ||
      nextMinutes > caps.maxExerciseMinutesPerDay
    ) {
      deferredPhysical.push(template);
      continue;
    }

    selected.push(template);
    physicalSelected = nextCount;
    exerciseMinutesSelected = nextMinutes;
  }

  return {
    selected,
    deferredPhysical,
    physicalSelected,
    exerciseMinutesSelected,
  };
}

/**
 * Validate a parent-configured benchmark using shared teen-safe ceilings.
 * Units containing "sec" / "min" use duration limits; otherwise the stricter
 * reps ceilings apply (custom numeric targets are not a free-form escape hatch).
 * AbsoluteMax is a last-resort backstop only — physical activities must still
 * fit reps or duration policy limits.
 */
export function validateExerciseBenchmark(
  value: number,
  unit: string
): { ok: true } | SafetyEngineError {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return err('unsafe_benchmark', 'Benchmark must be a positive number');
  }
  if (value > EXERCISE_BENCHMARK_LIMITS.absoluteMax) {
    return err('unsafe_benchmark', 'Benchmark exceeds the absolute safety ceiling');
  }

  const normalized = unit.trim().toLowerCase();
  if (!normalized) {
    return err('unsafe_benchmark', 'Benchmark unit is required');
  }

  const isDuration =
    normalized.includes('sec') ||
    normalized.includes('min') ||
    normalized === 's' ||
    normalized === 'm';

  if (isDuration) {
    const usesMinutes = normalized.includes('min') || normalized === 'm';
    if (!Number.isInteger(value)) {
      return err(
        'unsafe_benchmark',
        usesMinutes
          ? 'Duration benchmarks in minutes must be whole numbers'
          : 'Duration benchmarks in seconds must be whole numbers'
      );
    }
    const seconds = usesMinutes ? value * 60 : value;
    if (
      seconds < EXERCISE_BENCHMARK_LIMITS.durationSecondsMin ||
      seconds > EXERCISE_BENCHMARK_LIMITS.durationSecondsMax
    ) {
      return err(
        'unsafe_benchmark',
        `Duration benchmarks must be ${EXERCISE_BENCHMARK_LIMITS.durationSecondsMin}–${EXERCISE_BENCHMARK_LIMITS.durationSecondsMax} seconds (or equivalent minutes)`
      );
    }
    return { ok: true };
  }

  if (
    !Number.isInteger(value) ||
    value < EXERCISE_BENCHMARK_LIMITS.repsMin ||
    value > EXERCISE_BENCHMARK_LIMITS.repsMax
  ) {
    return err(
      'unsafe_benchmark',
      `Rep / custom numeric benchmarks must be ${EXERCISE_BENCHMARK_LIMITS.repsMin}–${EXERCISE_BENCHMARK_LIMITS.repsMax}`
    );
  }
  return { ok: true };
}

export function validateSafeRewards(
  xp: number,
  gold: number
): { ok: true } | SafetyEngineError {
  const payout = parseQuestPayout(xp, gold);
  if (!payout.ok) {
    return err('unsafe_rewards', payout.message);
  }
  if (payout.xp > REWARD_CAPS.xpMax) {
    return err('unsafe_rewards', `XP cannot exceed ${REWARD_CAPS.xpMax}`);
  }
  if (payout.gold > REWARD_CAPS.goldMax) {
    return err('unsafe_rewards', `Gold cannot exceed ${REWARD_CAPS.goldMax}`);
  }
  return { ok: true };
}

export function validateSafeText(
  title: string,
  description: string = ''
): { ok: true } | SafetyEngineError {
  const trimmedTitle = title.trim();
  if (!trimmedTitle) {
    return err('invalid_input', 'Title is required');
  }
  if (trimmedTitle.length > TEXT_LIMITS.titleMaxChars) {
    return err('invalid_input', `Title max ${TEXT_LIMITS.titleMaxChars} characters`);
  }
  if (description.length > TEXT_LIMITS.descriptionMaxChars) {
    return err(
      'invalid_input',
      `Description max ${TEXT_LIMITS.descriptionMaxChars} characters`
    );
  }
  return { ok: true };
}

/**
 * Soft-deactivate a quest template. Never deletes rows — history stays intact.
 */
export async function setQuestTemplateActive(
  db: SQLiteDatabase,
  templateId: number,
  active: boolean
): Promise<
  | { ok: true; kind: 'updated'; templateId: number; active: boolean }
  | SafetyEngineError
> {
  const result: SQLiteRunResult = await db.runAsync(
    `UPDATE quest_template SET active = ? WHERE id = ?`,
    active ? 1 : 0,
    templateId
  );
  if (result.changes === 0) {
    return err('template_not_found', `Quest template ${templateId} not found`);
  }
  return { ok: true, kind: 'updated', templateId, active };
}

export type WorkloadSnapshot = {
  caps: DailyCaps;
  isRestDay: boolean;
  restDayIso: number;
  physicalAssigned: number;
  exerciseMinutesAssigned: number;
  deferredPhysicalCount: number;
};

export async function getWorkloadSnapshot(
  db: SQLiteDatabase,
  today: string = getLocalDateString()
): Promise<WorkloadSnapshot> {
  const caps = await getDailyCaps(db);
  const restDayIso = await getRestDaySetting(db);
  const rest = getLocalIsoWeekday(today) === restDayIso;

  if (rest) {
    return {
      caps,
      isRestDay: true,
      restDayIso,
      physicalAssigned: 0,
      exerciseMinutesAssigned: 0,
      deferredPhysicalCount: 0,
    };
  }

  const rows = await db.getAllAsync<{
    category: string;
    timer_seconds: number | null;
  }>(
    `SELECT qt.category, qt.timer_seconds
     FROM quest_instance qi
     INNER JOIN quest_template qt ON qt.id = qi.template_id
     WHERE qi.date = ?`,
    today
  );

  let physicalAssigned = 0;
  let exerciseMinutesAssigned = 0;
  for (const row of rows) {
    if (row.category === 'physical') {
      physicalAssigned += 1;
      exerciseMinutesAssigned += estimatedMinutes(row.timer_seconds);
    }
  }

  const activePhysical = await db.getAllAsync<{ id: number }>(
    `SELECT id FROM quest_template WHERE active = 1 AND category = 'physical'`
  );
  const deferredPhysicalCount = Math.max(0, activePhysical.length - physicalAssigned);

  return {
    caps,
    isRestDay: false,
    restDayIso,
    physicalAssigned,
    exerciseMinutesAssigned,
    deferredPhysicalCount,
  };
}

export function isPhysicalCategory(category: QuestCategory | string): boolean {
  return category === 'physical';
}
