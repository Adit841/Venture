import type { SQLiteDatabase, SQLiteRunResult } from 'expo-sqlite';

import { RANK_ORDER } from '@/constants/game';
import {
  getNextRank,
  getTitleForRank,
  isImmediateNextRank,
  isRank,
  RANK_BENCHMARK_LIMITS,
} from '@/constants/ranks';
import { validateExerciseBenchmark } from '@/game/safety-engine';
import type {
  Rank,
  RankRequirement,
  RankTrial,
  RankTrialStatus,
  RankTrialType,
  RankTrialUiStatus,
} from '@/types/hunter';

export type RankEngineErrorCode =
  | 'hunter_not_found'
  | 'requirement_not_found'
  | 'requirement_inactive'
  | 'not_eligible'
  | 'invalid_rank'
  | 'rank_skip_blocked'
  | 'trial_already_pending'
  | 'trial_not_found'
  | 'trial_not_awaiting'
  | 'approval_not_allowed'
  | 'rejection_not_allowed'
  | 'claim_failed'
  | 'invalid_benchmark'
  | 'invalid_instructions'
  | 'invalid_trial_type'
  | 'max_rank';

export type RankEngineError = {
  ok: false;
  code: RankEngineErrorCode;
  message: string;
};

export type RankProgressSnapshot = {
  currentRank: Rank;
  level: number;
  xp: number;
  nextRank: Rank | null;
  nextRequirement: RankRequirement | null;
  /** locked | eligible | submitted | rejected | max */
  trialUiStatus: RankTrialUiStatus;
  activeTrial: RankTrial | null;
  /** Last rejected trial for the next rank (retryable). */
  lastRejectedTrial: RankTrial | null;
};

export type SubmitRankTrialInput = {
  /** Optional hunter note / result value for parent review. */
  note?: string;
  resultValue?: number | null;
};

export type SubmitRankTrialSuccess = {
  ok: true;
  kind: 'submitted';
  trialId: number;
  toRank: Rank;
};

export type ApproveRankTrialSuccess = {
  ok: true;
  kind: 'approved';
  trialId: number;
  fromRank: Rank;
  toRank: Rank;
};

export type RejectRankTrialSuccess = {
  ok: true;
  kind: 'rejected';
  trialId: number;
  rejectionReason: string | null;
};

export type UpdateRankRequirementInput = {
  minLevel: number;
  trialType: RankTrialType;
  benchmarkValue: number | null;
  benchmarkUnit: string;
  instructions: string;
  questTemplateId?: number | null;
  active?: boolean;
};

export type UpdateRankRequirementSuccess = {
  ok: true;
  kind: 'updated';
  toRank: Rank;
  /** Pending trials for this rank that were auto-rejected after the edit. */
  invalidatedPendingCount: number;
};

/** Shown when Admin edits a requirement while trials are awaiting approval. */
export const REQUIREMENT_CHANGED_REJECTION_REASON =
  'Trial requirements were updated. Please submit again.';

export type SubmitRankTrialResult = SubmitRankTrialSuccess | RankEngineError;
export type ApproveRankTrialResult = ApproveRankTrialSuccess | RankEngineError;
export type RejectRankTrialResult = RejectRankTrialSuccess | RankEngineError;
export type UpdateRankRequirementResult = UpdateRankRequirementSuccess | RankEngineError;

type HunterRankRow = {
  rank: string;
  level: number;
  xp: number;
};

type RequirementRow = {
  to_rank: string;
  min_level: number;
  trial_type: string;
  benchmark_value: number | null;
  benchmark_unit: string;
  instructions: string;
  quest_template_id: number | null;
  sort_order: number;
  active: number;
};

type TrialRow = {
  id: number;
  from_rank: string;
  to_rank: string;
  status: RankTrialStatus;
  note: string | null;
  result_value: number | null;
  submitted_at: string;
  resolved_at: string | null;
  rejection_reason: string | null;
  requirement_trial_type: string | null;
  requirement_min_level: number | null;
  requirement_benchmark_value: number | null;
  requirement_benchmark_unit: string | null;
  requirement_instructions: string | null;
  requirement_quest_template_id: number | null;
};

const TRIAL_SELECT = `id, from_rank, to_rank, status, note, result_value,
            submitted_at, resolved_at, rejection_reason,
            requirement_trial_type, requirement_min_level, requirement_benchmark_value,
            requirement_benchmark_unit, requirement_instructions, requirement_quest_template_id`;

function err(code: RankEngineErrorCode, message: string): RankEngineError {
  return { ok: false, code, message };
}

function mapRequirement(row: RequirementRow): RankRequirement {
  return {
    toRank: row.to_rank as Rank,
    minLevel: row.min_level,
    trialType: row.trial_type as RankTrialType,
    benchmarkValue: row.benchmark_value,
    benchmarkUnit: row.benchmark_unit,
    instructions: row.instructions,
    questTemplateId: row.quest_template_id,
    sortOrder: row.sort_order,
    active: row.active === 1,
  };
}

function mapTrial(row: TrialRow): RankTrial {
  return {
    id: row.id,
    fromRank: row.from_rank as Rank,
    toRank: row.to_rank as Rank,
    status: row.status,
    note: row.note,
    resultValue: row.result_value,
    submittedAt: row.submitted_at,
    resolvedAt: row.resolved_at,
    rejectionReason: row.rejection_reason,
    requirementTrialType: row.requirement_trial_type
      ? (row.requirement_trial_type as RankTrialType)
      : null,
    requirementMinLevel: row.requirement_min_level,
    requirementBenchmarkValue: row.requirement_benchmark_value,
    requirementBenchmarkUnit: row.requirement_benchmark_unit,
    requirementInstructions: row.requirement_instructions,
    requirementQuestTemplateId: row.requirement_quest_template_id,
  };
}

const TRIAL_TYPES: RankTrialType[] = ['reps', 'duration', 'quest', 'custom'];

export function isRankTrialType(value: string): value is RankTrialType {
  return (TRIAL_TYPES as string[]).includes(value);
}

/**
 * Validate parent-configured benchmark fields before save.
 * Keeps targets bodyweight-focused and within soft age-appropriate caps.
 */
export function validateRankRequirementInput(
  input: UpdateRankRequirementInput
): { ok: true } | RankEngineError {
  if (!Number.isInteger(input.minLevel) || input.minLevel < 1 || input.minLevel > 99) {
    return err('invalid_benchmark', 'Minimum level must be a whole number from 1 to 99.');
  }
  if (!isRankTrialType(input.trialType)) {
    return err('invalid_trial_type', 'Unknown trial type.');
  }

  const instructions = input.instructions.trim();
  if (!instructions) {
    return err('invalid_instructions', 'Trial instructions are required.');
  }
  if (instructions.length > RANK_BENCHMARK_LIMITS.instructionsMaxChars) {
    return err(
      'invalid_instructions',
      `Keep instructions under ${RANK_BENCHMARK_LIMITS.instructionsMaxChars} characters.`
    );
  }

  const unit = input.benchmarkUnit.trim();

  if (input.trialType === 'reps') {
    const value = input.benchmarkValue;
    if (value == null || !Number.isInteger(value)) {
      return err('invalid_benchmark', 'Rep trials need a whole-number target.');
    }
    if (value < RANK_BENCHMARK_LIMITS.repsMin || value > RANK_BENCHMARK_LIMITS.repsMax) {
      return err(
        'invalid_benchmark',
        `Reps must be between ${RANK_BENCHMARK_LIMITS.repsMin} and ${RANK_BENCHMARK_LIMITS.repsMax}.`
      );
    }
    if (!unit) {
      return err('invalid_benchmark', 'Add a unit such as push-ups.');
    }
  }

  if (input.trialType === 'duration') {
    const value = input.benchmarkValue;
    if (value == null || !Number.isInteger(value)) {
      return err('invalid_benchmark', 'Duration trials need whole seconds.');
    }
    if (
      value < RANK_BENCHMARK_LIMITS.durationSecondsMin ||
      value > RANK_BENCHMARK_LIMITS.durationSecondsMax
    ) {
      return err(
        'invalid_benchmark',
        `Duration must be between ${RANK_BENCHMARK_LIMITS.durationSecondsMin} and ${RANK_BENCHMARK_LIMITS.durationSecondsMax} seconds.`
      );
    }
  }

  if (input.trialType === 'quest') {
    if (input.questTemplateId == null || !Number.isInteger(input.questTemplateId)) {
      return err('invalid_benchmark', 'Quest trials need a linked quest template.');
    }
  }

  // Custom numeric targets still use shared teen-safe ceilings — free text alone
  // is fine, but a numeric value is not an escape hatch from reps/duration policy.
  if (input.trialType === 'custom' && input.benchmarkValue != null) {
    const safe = validateExerciseBenchmark(input.benchmarkValue, unit || 'custom');
    if (!safe.ok) {
      return err('invalid_benchmark', safe.message);
    }
  }

  return { ok: true };
}

async function loadHunter(db: SQLiteDatabase): Promise<HunterRankRow | null> {
  return db.getFirstAsync<HunterRankRow>(
    'SELECT rank, level, xp FROM hunter WHERE id = 1'
  );
}

export async function getRankRequirement(
  db: SQLiteDatabase,
  toRank: Rank
): Promise<RankRequirement | null> {
  const row = await db.getFirstAsync<RequirementRow>(
    `SELECT to_rank, min_level, trial_type, benchmark_value, benchmark_unit,
            instructions, quest_template_id, sort_order, active
     FROM rank_requirement WHERE to_rank = ?`,
    toRank
  );
  return row ? mapRequirement(row) : null;
}

export async function listRankRequirements(
  db: SQLiteDatabase
): Promise<RankRequirement[]> {
  const rows = await db.getAllAsync<RequirementRow>(
    `SELECT to_rank, min_level, trial_type, benchmark_value, benchmark_unit,
            instructions, quest_template_id, sort_order, active
     FROM rank_requirement
     ORDER BY sort_order ASC`
  );
  return rows.map(mapRequirement);
}

export async function getPendingRankTrials(db: SQLiteDatabase): Promise<RankTrial[]> {
  const rows = await db.getAllAsync<TrialRow>(
    `SELECT ${TRIAL_SELECT}
     FROM rank_trial
     WHERE status = 'awaiting_approval'
     ORDER BY id ASC`
  );
  return rows.map(mapTrial);
}

async function getLatestTrialForTarget(
  db: SQLiteDatabase,
  toRank: Rank
): Promise<RankTrial | null> {
  const row = await db.getFirstAsync<TrialRow>(
    `SELECT ${TRIAL_SELECT}
     FROM rank_trial
     WHERE to_rank = ?
     ORDER BY id DESC
     LIMIT 1`,
    toRank
  );
  return row ? mapTrial(row) : null;
}

export async function getRankProgressSnapshot(
  db: SQLiteDatabase
): Promise<RankProgressSnapshot | RankEngineError> {
  const hunter = await loadHunter(db);
  if (!hunter || !isRank(hunter.rank)) {
    return err('hunter_not_found', 'Hunter rank is missing or invalid');
  }

  const currentRank = hunter.rank;
  const nextRank = getNextRank(currentRank);

  if (!nextRank) {
    return {
      currentRank,
      level: hunter.level,
      xp: hunter.xp,
      nextRank: null,
      nextRequirement: null,
      trialUiStatus: 'max',
      activeTrial: null,
      lastRejectedTrial: null,
    };
  }

  const requirement = await getRankRequirement(db, nextRank);
  const latest = await getLatestTrialForTarget(db, nextRank);
  const activeTrial = latest?.status === 'awaiting_approval' ? latest : null;
  const lastRejectedTrial = latest?.status === 'rejected' ? latest : null;

  let trialUiStatus: RankTrialUiStatus = 'locked';
  if (activeTrial) {
    trialUiStatus = 'submitted';
  } else if (!requirement || !requirement.active) {
    trialUiStatus = 'locked';
  } else if (hunter.level < requirement.minLevel) {
    trialUiStatus = 'locked';
  } else if (lastRejectedTrial) {
    trialUiStatus = 'rejected';
  } else {
    trialUiStatus = 'eligible';
  }

  return {
    currentRank,
    level: hunter.level,
    xp: hunter.xp,
    nextRank,
    nextRequirement: requirement,
    trialUiStatus,
    activeTrial,
    lastRejectedTrial,
  };
}

/**
 * Hunter submits the next-rank trial. Awards no XP/Gold/stats.
 * Does not change rank.
 */
export async function submitRankTrial(
  db: SQLiteDatabase,
  input: SubmitRankTrialInput = {}
): Promise<SubmitRankTrialResult> {
  let outcome: SubmitRankTrialResult = err('hunter_not_found', 'Hunter not found');

  await db.withExclusiveTransactionAsync(async (txn) => {
    const hunter = await loadHunter(txn);
    if (!hunter || !isRank(hunter.rank)) {
      outcome = err('hunter_not_found', 'Hunter rank is missing or invalid');
      return;
    }

    const nextRank = getNextRank(hunter.rank);
    if (!nextRank) {
      outcome = err('max_rank', 'Already at maximum rank');
      return;
    }

    const requirement = await getRankRequirement(txn, nextRank);
    if (!requirement) {
      outcome = err('requirement_not_found', `No trial configured for rank ${nextRank}`);
      return;
    }
    if (!requirement.active) {
      outcome = err('requirement_inactive', `Rank ${nextRank} trial is inactive`);
      return;
    }
    if (hunter.level < requirement.minLevel) {
      outcome = err(
        'not_eligible',
        `Reach level ${requirement.minLevel} before attempting rank ${nextRank}`
      );
      return;
    }

    const pending = await txn.getFirstAsync<{ id: number }>(
      `SELECT id FROM rank_trial
       WHERE to_rank = ? AND status = 'awaiting_approval'
       LIMIT 1`,
      nextRank
    );
    if (pending) {
      outcome = err('trial_already_pending', 'A rank trial is already awaiting approval');
      return;
    }

    const noteRaw = input.note?.trim() ?? '';
    if (noteRaw.length > RANK_BENCHMARK_LIMITS.noteMaxChars) {
      outcome = err(
        'invalid_benchmark',
        `Keep your note under ${RANK_BENCHMARK_LIMITS.noteMaxChars} characters.`
      );
      return;
    }

    const submittedAt = new Date().toISOString();
    // Snapshot live requirement onto the trial so later Admin edits cannot
    // silently change what this submission was attempting.
    const insert: SQLiteRunResult = await txn.runAsync(
      `INSERT INTO rank_trial
        (from_rank, to_rank, status, note, result_value, submitted_at, resolved_at, rejection_reason,
         requirement_trial_type, requirement_min_level, requirement_benchmark_value,
         requirement_benchmark_unit, requirement_instructions, requirement_quest_template_id)
       VALUES (?, ?, 'awaiting_approval', ?, ?, ?, NULL, NULL, ?, ?, ?, ?, ?, ?)`,
      hunter.rank,
      nextRank,
      noteRaw || null,
      input.resultValue ?? null,
      submittedAt,
      requirement.trialType,
      requirement.minLevel,
      requirement.benchmarkValue,
      requirement.benchmarkUnit,
      requirement.instructions,
      requirement.questTemplateId
    );

    outcome = {
      ok: true,
      kind: 'submitted',
      trialId: Number(insert.lastInsertRowId),
      toRank: nextRank,
    };
  });

  return outcome;
}

class RankClaimRollbackError extends Error {
  readonly engineError: RankEngineError;

  constructor(engineError: RankEngineError) {
    super(engineError.message);
    this.name = 'RankClaimRollbackError';
    this.engineError = engineError;
  }
}

/**
 * Parent approval: advance exactly one rank. Idempotent against double approve.
 */
export async function approveRankTrial(
  db: SQLiteDatabase,
  trialId: number
): Promise<ApproveRankTrialResult> {
  let outcome: ApproveRankTrialResult = err('trial_not_found', 'Trial not found');

  try {
    await db.withExclusiveTransactionAsync(async (txn) => {
      const trial = await txn.getFirstAsync<TrialRow>(
        `SELECT ${TRIAL_SELECT}
         FROM rank_trial WHERE id = ?`,
        trialId
      );
      if (!trial) {
        outcome = err('trial_not_found', `Trial ${trialId} was not found`);
        return;
      }
      if (trial.status !== 'awaiting_approval') {
        outcome = err(
          'trial_not_awaiting',
          `Trial is ${trial.status}, expected awaiting_approval`
        );
        return;
      }
      if (!isRank(trial.from_rank) || !isRank(trial.to_rank)) {
        outcome = err('invalid_rank', 'Trial ranks are invalid');
        return;
      }
      if (!isImmediateNextRank(trial.from_rank, trial.to_rank)) {
        outcome = err('rank_skip_blocked', 'Trial would skip a rank');
        return;
      }

      const hunter = await loadHunter(txn);
      if (!hunter || !isRank(hunter.rank)) {
        outcome = err('hunter_not_found', 'Hunter not found');
        return;
      }
      if (hunter.rank !== trial.from_rank) {
        outcome = err(
          'approval_not_allowed',
          `Hunter is rank ${hunter.rank}, expected ${trial.from_rank}`
        );
        return;
      }
      if (getNextRank(hunter.rank) !== trial.to_rank) {
        outcome = err('rank_skip_blocked', 'Hunter is not eligible for this rank step');
        return;
      }

      const claimTrial: SQLiteRunResult = await txn.runAsync(
        `UPDATE rank_trial
         SET status = 'approved', resolved_at = ?, rejection_reason = NULL
         WHERE id = ? AND status = 'awaiting_approval'`,
        new Date().toISOString(),
        trialId
      );
      if (claimTrial.changes === 0) {
        outcome = err('trial_not_awaiting', 'Trial was no longer awaiting approval');
        return;
      }

      if (!isRank(trial.to_rank)) {
        outcome = err('invalid_rank', `Invalid target rank ${trial.to_rank}`);
        return;
      }

      const claimRank: SQLiteRunResult = await txn.runAsync(
        `UPDATE hunter
         SET rank = ?, title = ?
         WHERE id = 1 AND rank = ?`,
        trial.to_rank,
        getTitleForRank(trial.to_rank),
        trial.from_rank
      );
      if (claimRank.changes === 0) {
        throw new RankClaimRollbackError(
          err('claim_failed', 'Failed to advance hunter rank')
        );
      }

      await txn.runAsync(
        `INSERT INTO rank_advancement (from_rank, to_rank, trial_id, advanced_at)
         VALUES (?, ?, ?, ?)`,
        trial.from_rank,
        trial.to_rank,
        trialId,
        new Date().toISOString()
      );

      outcome = {
        ok: true,
        kind: 'approved',
        trialId,
        fromRank: trial.from_rank,
        toRank: trial.to_rank,
      };
    });
  } catch (error) {
    if (error instanceof RankClaimRollbackError) {
      return error.engineError;
    }
    throw error;
  }

  return outcome;
}

export async function rejectRankTrial(
  db: SQLiteDatabase,
  trialId: number,
  reason?: string
): Promise<RejectRankTrialResult> {
  let outcome: RejectRankTrialResult = err('trial_not_found', 'Trial not found');

  await db.withExclusiveTransactionAsync(async (txn) => {
    const trial = await txn.getFirstAsync<TrialRow>(
      `SELECT ${TRIAL_SELECT}
       FROM rank_trial WHERE id = ?`,
      trialId
    );
    if (!trial) {
      outcome = err('trial_not_found', `Trial ${trialId} was not found`);
      return;
    }
    if (trial.status !== 'awaiting_approval') {
      outcome = err(
        'rejection_not_allowed',
        `Trial is ${trial.status}, expected awaiting_approval`
      );
      return;
    }

    const rejectionReason = reason?.trim() ? reason.trim() : null;
    const claim: SQLiteRunResult = await txn.runAsync(
      `UPDATE rank_trial
       SET status = 'rejected', resolved_at = ?, rejection_reason = ?
       WHERE id = ? AND status = 'awaiting_approval'`,
      new Date().toISOString(),
      rejectionReason,
      trialId
    );
    if (claim.changes === 0) {
      outcome = err('rejection_not_allowed', 'Trial was no longer awaiting approval');
      return;
    }

    outcome = {
      ok: true,
      kind: 'rejected',
      trialId,
      rejectionReason,
    };
  });

  return outcome;
}

export async function updateRankRequirement(
  db: SQLiteDatabase,
  toRank: Rank,
  input: UpdateRankRequirementInput
): Promise<UpdateRankRequirementResult> {
  if (!isRank(toRank) || toRank === 'E') {
    return err('invalid_rank', 'Cannot configure requirement for rank E');
  }

  const validated = validateRankRequirementInput(input);
  if (!validated.ok) {
    return validated;
  }

  let outcome: UpdateRankRequirementResult = err(
    'requirement_not_found',
    `No requirement for rank ${toRank}`
  );

  await db.withExclusiveTransactionAsync(async (txn) => {
    const existing = await getRankRequirement(txn, toRank);
    if (!existing) {
      outcome = err('requirement_not_found', `No requirement for rank ${toRank}`);
      return;
    }

    if (input.trialType === 'quest') {
      const templateId = input.questTemplateId;
      if (templateId == null || !Number.isInteger(templateId)) {
        outcome = err('invalid_benchmark', 'Quest trials need a linked quest template.');
        return;
      }
      const template = await txn.getFirstAsync<{ id: number }>(
        `SELECT id FROM quest_template WHERE id = ?`,
        templateId
      );
      if (!template) {
        outcome = err('invalid_benchmark', 'Linked quest template was not found.');
        return;
      }
    }

    const active = input.active === false ? 0 : 1;
    const unit =
      input.trialType === 'duration'
        ? input.benchmarkUnit.trim() || 'seconds'
        : input.benchmarkUnit.trim();

    await txn.runAsync(
      `UPDATE rank_requirement
       SET min_level = ?,
           trial_type = ?,
           benchmark_value = ?,
           benchmark_unit = ?,
           instructions = ?,
           quest_template_id = ?,
           active = ?
       WHERE to_rank = ?`,
      input.minLevel,
      input.trialType,
      input.benchmarkValue,
      unit,
      input.instructions.trim(),
      input.trialType === 'quest' ? (input.questTemplateId ?? null) : null,
      active,
      toRank
    );

    // Safest consistent policy: any requirement edit invalidates pending trials
    // for this target rank so parents cannot approve against a mismatched benchmark.
    // Historical approved/rejected trials and advancement rows are left untouched.
    const invalidate: SQLiteRunResult = await txn.runAsync(
      `UPDATE rank_trial
       SET status = 'rejected',
           resolved_at = ?,
           rejection_reason = ?
       WHERE to_rank = ? AND status = 'awaiting_approval'`,
      new Date().toISOString(),
      REQUIREMENT_CHANGED_REJECTION_REASON,
      toRank
    );

    outcome = {
      ok: true,
      kind: 'updated',
      toRank,
      invalidatedPendingCount: invalidate.changes,
    };
  });

  return outcome;
}

/** Exported for verification: ladder order is fixed. */
export function getRankLadder(): readonly Rank[] {
  return RANK_ORDER;
}
