import type { SQLiteDatabase, SQLiteRunResult } from 'expo-sqlite';

import { withDbTransaction } from '@/db/with-db-transaction';
import { assertNotFrozenForPlay } from '@/game/daily-rollover-engine';
import { awardQuestRewards } from '@/game/quest-engine';
import { parseQuestPayout, parseStatRewards } from '@/game/progression-engine';
import { validateSafeRewards, validateSafeText } from '@/game/safety-engine';
import type { QuestRewardsAwarded, StatRewardMap } from '@/game/types';
import type {
  ProofType,
  SpecialQuest,
  SpecialQuestAttempt,
  SpecialQuestAttemptStatus,
  SpecialQuestUiState,
} from '@/types/hunter';
import {
  compareLocalDates,
  getLocalDateString,
  isLocalDateInRange,
} from '@/utils/local-date';

export type SpecialQuestEngineErrorCode =
  | 'quest_not_found'
  | 'attempt_not_found'
  | 'invalid_input'
  | 'invalid_rewards'
  | 'invalid_stat_rewards'
  | 'not_available'
  | 'expired'
  | 'inactive'
  | 'limit_reached'
  | 'not_pending'
  | 'proof_missing'
  | 'approval_not_allowed'
  | 'rejection_not_allowed'
  | 'already_claimed'
  | 'claim_failed'
  | 'hunter_not_found'
  | 'unsafe_rewards'
  | 'frozen';

export type SpecialQuestEngineError = {
  ok: false;
  code: SpecialQuestEngineErrorCode;
  message: string;
};

export type UpsertSpecialQuestInput = {
  title: string;
  description?: string;
  startDate?: string | null;
  endDate?: string | null;
  xp: number;
  gold: number;
  statRewards?: string;
  proofType?: ProofType;
  requiresApproval?: boolean;
  maxCompletions?: number;
  active?: boolean;
};

type ValidatedPayout = {
  xp: number;
  gold: number;
  stats: StatRewardMap;
};

class SpecialQuestRollbackError extends Error {
  readonly engineError: SpecialQuestEngineError;

  constructor(engineError: SpecialQuestEngineError) {
    super(engineError.message);
    this.name = 'SpecialQuestRollbackError';
    this.engineError = engineError;
  }
}

function err(
  code: SpecialQuestEngineErrorCode,
  message: string
): SpecialQuestEngineError {
  return { ok: false, code, message };
}

function isProofType(value: string): value is ProofType {
  return value === 'none' || value === 'photo' || value === 'video' || value === 'note';
}

function needsApproval(proofType: ProofType, requiresApproval: boolean): boolean {
  return requiresApproval || proofType !== 'none';
}

function validatePayout(
  xp: number,
  gold: number,
  statRewards: string
): { ok: true; payout: ValidatedPayout } | SpecialQuestEngineError {
  const payout = parseQuestPayout(xp, gold);
  if (!payout.ok) return err('invalid_rewards', payout.message);
  const stats = parseStatRewards(statRewards);
  if (!stats.ok) return err('invalid_stat_rewards', stats.message);
  return { ok: true, payout: { xp: payout.xp, gold: payout.gold, stats: stats.rewards } };
}

function validateDates(
  startDate: string | null,
  endDate: string | null
): SpecialQuestEngineError | null {
  if (startDate != null && !/^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
    return err('invalid_input', 'start_date must be YYYY-MM-DD');
  }
  if (endDate != null && !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
    return err('invalid_input', 'end_date must be YYYY-MM-DD');
  }
  if (startDate != null && endDate != null && compareLocalDates(endDate, startDate) < 0) {
    return err('invalid_input', 'end_date must be on or after start_date');
  }
  return null;
}

type SpecialQuestRow = {
  id: number;
  title: string;
  description: string;
  start_date: string | null;
  end_date: string | null;
  xp: number;
  gold: number;
  stat_rewards: string;
  proof_type: string;
  requires_approval: number;
  max_completions: number;
  active: number;
  created_at: string;
  updated_at: string;
};

type AttemptRow = {
  id: number;
  special_quest_id: number;
  title: string;
  description: string;
  xp: number;
  gold: number;
  stat_rewards: string;
  proof_type: string;
  requires_approval: number;
  status: string;
  proof_uri: string | null;
  submitted_at: string | null;
  completed_at: string | null;
  rejection_reason: string | null;
  rewards_claimed: number;
  created_at: string;
};

function deriveUiState(
  row: SpecialQuestRow,
  completionCount: number,
  today: string
): SpecialQuestUiState {
  if (row.active !== 1) return 'inactive';
  if (row.end_date != null && compareLocalDates(today, row.end_date) > 0) return 'expired';
  if (completionCount >= row.max_completions) return 'completed';
  if (row.start_date != null && compareLocalDates(today, row.start_date) < 0) return 'inactive';
  return 'active';
}

function mapAttempt(row: AttemptRow): SpecialQuestAttempt {
  return {
    id: row.id,
    specialQuestId: row.special_quest_id,
    title: row.title,
    description: row.description,
    xp: row.xp,
    gold: row.gold,
    statRewards: row.stat_rewards,
    proofType: isProofType(row.proof_type) ? row.proof_type : 'none',
    requiresApproval: row.requires_approval === 1,
    status: row.status as SpecialQuestAttemptStatus,
    proofUri: row.proof_uri,
    submittedAt: row.submitted_at,
    completedAt: row.completed_at,
    rejectionReason: row.rejection_reason,
    rewardsClaimed: row.rewards_claimed === 1,
    createdAt: row.created_at,
  };
}

async function countCompletions(db: SQLiteDatabase, questId: number): Promise<number> {
  const row = await db.getFirstAsync<{ total: number }>(
    `SELECT COUNT(*) AS total FROM special_quest_attempt
     WHERE special_quest_id = ?
       AND status IN ('completed', 'approved')`,
    questId
  );
  return row?.total ?? 0;
}

async function mapQuest(
  db: SQLiteDatabase,
  row: SpecialQuestRow,
  today: string
): Promise<SpecialQuest> {
  const completionCount = await countCompletions(db, row.id);
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    startDate: row.start_date,
    endDate: row.end_date,
    xp: row.xp,
    gold: row.gold,
    statRewards: row.stat_rewards,
    proofType: isProofType(row.proof_type) ? row.proof_type : 'none',
    requiresApproval: row.requires_approval === 1,
    maxCompletions: row.max_completions,
    active: row.active === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    completionCount,
    uiState: deriveUiState(row, completionCount, today),
  };
}

export async function listSpecialQuests(
  db: SQLiteDatabase,
  today: string = getLocalDateString()
): Promise<SpecialQuest[]> {
  const rows = await db.getAllAsync<SpecialQuestRow>(
    `SELECT id, title, description, start_date, end_date, xp, gold, stat_rewards,
            proof_type, requires_approval, max_completions, active, created_at, updated_at
     FROM special_quest
     ORDER BY active DESC, id DESC`
  );
  const quests: SpecialQuest[] = [];
  for (const row of rows) {
    quests.push(await mapQuest(db, row, today));
  }
  return quests;
}

export async function listAvailableSpecialQuests(
  db: SQLiteDatabase,
  today: string = getLocalDateString()
): Promise<SpecialQuest[]> {
  const all = await listSpecialQuests(db, today);
  return all.filter((quest) => quest.uiState === 'active');
}

export async function getSpecialQuest(
  db: SQLiteDatabase,
  questId: number,
  today: string = getLocalDateString()
): Promise<SpecialQuest | null> {
  const row = await db.getFirstAsync<SpecialQuestRow>(
    `SELECT id, title, description, start_date, end_date, xp, gold, stat_rewards,
            proof_type, requires_approval, max_completions, active, created_at, updated_at
     FROM special_quest WHERE id = ?`,
    questId
  );
  if (!row) return null;
  return mapQuest(db, row, today);
}

export async function createSpecialQuest(
  db: SQLiteDatabase,
  input: UpsertSpecialQuestInput
): Promise<{ ok: true; kind: 'created'; questId: number } | SpecialQuestEngineError> {
  const title = input.title?.trim() ?? '';
  const description = input.description?.trim() ?? '';
  const textOk = validateSafeText(title, description);
  if (!textOk.ok) return err('invalid_input', textOk.message);

  const startDate = input.startDate ?? null;
  const endDate = input.endDate ?? null;
  const dateError = validateDates(startDate, endDate);
  if (dateError) return dateError;

  const proofType = input.proofType ?? 'none';
  if (!isProofType(proofType)) return err('invalid_input', 'Invalid proof type');

  const maxCompletions = input.maxCompletions ?? 1;
  if (!Number.isInteger(maxCompletions) || maxCompletions < 1 || maxCompletions > 100) {
    return err('invalid_input', 'max_completions must be 1–100');
  }

  const rewardOk = validateSafeRewards(input.xp, input.gold);
  if (!rewardOk.ok) return err('invalid_rewards', rewardOk.message);

  const statRewards = input.statRewards ?? '{}';
  const payout = validatePayout(input.xp, input.gold, statRewards);
  if (!payout.ok) return payout;

  const now = new Date().toISOString();
  const insert = await db.runAsync(
    `INSERT INTO special_quest
      (title, description, start_date, end_date, xp, gold, stat_rewards, proof_type,
       requires_approval, max_completions, active, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    title,
    description,
    startDate,
    endDate,
    payout.payout.xp,
    payout.payout.gold,
    statRewards,
    proofType,
    input.requiresApproval ? 1 : 0,
    maxCompletions,
    input.active === false ? 0 : 1,
    now,
    now
  );

  return { ok: true, kind: 'created', questId: Number(insert.lastInsertRowId) };
}

export async function updateSpecialQuest(
  db: SQLiteDatabase,
  questId: number,
  input: UpsertSpecialQuestInput
): Promise<{ ok: true; kind: 'updated'; questId: number } | SpecialQuestEngineError> {
  const existing = await db.getFirstAsync<{ id: number }>(
    `SELECT id FROM special_quest WHERE id = ?`,
    questId
  );
  if (!existing) return err('quest_not_found', `Special quest ${questId} not found`);

  const title = input.title?.trim() ?? '';
  const description = input.description?.trim() ?? '';
  const textOk = validateSafeText(title, description);
  if (!textOk.ok) return err('invalid_input', textOk.message);

  const startDate = input.startDate ?? null;
  const endDate = input.endDate ?? null;
  const dateError = validateDates(startDate, endDate);
  if (dateError) return dateError;

  const proofType = input.proofType ?? 'none';
  if (!isProofType(proofType)) return err('invalid_input', 'Invalid proof type');

  const maxCompletions = input.maxCompletions ?? 1;
  if (!Number.isInteger(maxCompletions) || maxCompletions < 1 || maxCompletions > 100) {
    return err('invalid_input', 'max_completions must be 1–100');
  }

  const rewardOk = validateSafeRewards(input.xp, input.gold);
  if (!rewardOk.ok) return err('invalid_rewards', rewardOk.message);

  const statRewards = input.statRewards ?? '{}';
  const payout = validatePayout(input.xp, input.gold, statRewards);
  if (!payout.ok) return payout;

  // Template edits do not rewrite historical special_quest_attempt snapshots.
  await db.runAsync(
    `UPDATE special_quest
     SET title = ?, description = ?, start_date = ?, end_date = ?, xp = ?, gold = ?,
         stat_rewards = ?, proof_type = ?, requires_approval = ?, max_completions = ?,
         active = ?, updated_at = ?
     WHERE id = ?`,
    title,
    description,
    startDate,
    endDate,
    payout.payout.xp,
    payout.payout.gold,
    statRewards,
    proofType,
    input.requiresApproval ? 1 : 0,
    maxCompletions,
    input.active === false ? 0 : 1,
    new Date().toISOString(),
    questId
  );

  return { ok: true, kind: 'updated', questId };
}

export async function setSpecialQuestActive(
  db: SQLiteDatabase,
  questId: number,
  active: boolean
): Promise<{ ok: true; kind: 'updated'; questId: number; active: boolean } | SpecialQuestEngineError> {
  const claim: SQLiteRunResult = await db.runAsync(
    `UPDATE special_quest SET active = ?, updated_at = ? WHERE id = ?`,
    active ? 1 : 0,
    new Date().toISOString(),
    questId
  );
  if (claim.changes === 0) {
    return err('quest_not_found', `Special quest ${questId} not found`);
  }
  return { ok: true, kind: 'updated', questId, active };
}

async function loadAttempt(db: SQLiteDatabase, attemptId: number): Promise<AttemptRow | null> {
  return db.getFirstAsync<AttemptRow>(
    `SELECT id, special_quest_id, title, description, xp, gold, stat_rewards, proof_type,
            requires_approval, status, proof_uri, submitted_at, completed_at,
            rejection_reason, rewards_claimed, created_at
     FROM special_quest_attempt WHERE id = ?`,
    attemptId
  );
}

/**
 * Start a new attempt if the special quest is currently available.
 * Snapshots title/rewards so later template edits do not change in-flight history.
 */
export async function startSpecialQuestAttempt(
  db: SQLiteDatabase,
  questId: number,
  today: string = getLocalDateString()
): Promise<{ ok: true; kind: 'started'; attemptId: number } | SpecialQuestEngineError> {
  const quest = await getSpecialQuest(db, questId, today);
  if (!quest) return err('quest_not_found', `Special quest ${questId} not found`);
  if (!quest.active) return err('inactive', 'Special quest is inactive');
  if (quest.uiState === 'expired') {
    return err('expired', 'Special quest has expired');
  }
  if (!isLocalDateInRange(today, quest.startDate, quest.endDate)) {
    return err('not_available', 'Special quest is not available today');
  }
  if (quest.completionCount >= quest.maxCompletions) {
    return err('limit_reached', 'Special quest completion limit reached');
  }

  // Reuse an open pending attempt rather than stacking duplicates.
  const open = await db.getFirstAsync<{ id: number }>(
    `SELECT id FROM special_quest_attempt
     WHERE special_quest_id = ? AND status = 'pending'
     ORDER BY id DESC LIMIT 1`,
    questId
  );
  if (open) {
    return { ok: true, kind: 'started', attemptId: open.id };
  }

  const insert = await db.runAsync(
    `INSERT INTO special_quest_attempt
      (special_quest_id, title, description, xp, gold, stat_rewards, proof_type,
       requires_approval, status, rewards_claimed, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', 0, ?)`,
    quest.id,
    quest.title,
    quest.description,
    quest.xp,
    quest.gold,
    quest.statRewards,
    quest.proofType,
    quest.requiresApproval ? 1 : 0,
    new Date().toISOString()
  );

  return { ok: true, kind: 'started', attemptId: Number(insert.lastInsertRowId) };
}

async function claimAttemptRewards(
  db: SQLiteDatabase,
  attempt: AttemptRow,
  nextStatus: 'completed' | 'approved'
): Promise<
  | { ok: true; rewards: QuestRewardsAwarded }
  | SpecialQuestEngineError
> {
  const payout = validatePayout(attempt.xp, attempt.gold, attempt.stat_rewards);
  if (!payout.ok) return payout;

  const claim: SQLiteRunResult = await db.runAsync(
    `UPDATE special_quest_attempt
     SET status = ?, rewards_claimed = 1, completed_at = COALESCE(completed_at, ?)
     WHERE id = ? AND rewards_claimed = 0`,
    nextStatus,
    new Date().toISOString(),
    attempt.id
  );
  if (claim.changes === 0) {
    return err('already_claimed', 'Special quest rewards were already claimed');
  }

  const awarded = await awardQuestRewards(db, payout.payout);
  if (!awarded.ok) {
    throw new SpecialQuestRollbackError(
      err(awarded.code as SpecialQuestEngineErrorCode, awarded.message)
    );
  }
  return { ok: true, rewards: awarded.rewards };
}

export async function completeSpecialQuestAttempt(
  db: SQLiteDatabase,
  attemptId: number,
  input: { proofSubmission?: string } = {},
  today: string = getLocalDateString()
): Promise<
  | {
      ok: true;
      kind: 'completed' | 'awaiting_approval';
      attemptId: number;
      rewards?: QuestRewardsAwarded;
    }
  | SpecialQuestEngineError
> {
  let outcome:
    | {
        ok: true;
        kind: 'completed' | 'awaiting_approval';
        attemptId: number;
        rewards?: QuestRewardsAwarded;
      }
    | SpecialQuestEngineError = err('attempt_not_found', 'Attempt not found');

  try {
    await withDbTransaction(db, async (txn) => {
      const freeze = await assertNotFrozenForPlay(txn, today);
      if (!freeze.ok) {
        outcome = err('frozen', freeze.message);
        return;
      }

      const attempt = await loadAttempt(txn, attemptId);
      if (!attempt) {
        outcome = err('attempt_not_found', `Attempt ${attemptId} not found`);
        return;
      }
      if (attempt.status !== 'pending') {
        outcome = err('not_pending', `Attempt is ${attempt.status}`);
        return;
      }

      // Validity rule: new completions only while the live template is available today.
      const live = await getSpecialQuest(txn, attempt.special_quest_id, today);
      if (!live) {
        outcome = err('quest_not_found', 'Special quest template missing');
        return;
      }
      if (!live.active) {
        outcome = err('inactive', 'Special quest is inactive');
        return;
      }
      if (live.uiState === 'expired' || !isLocalDateInRange(today, live.startDate, live.endDate)) {
        outcome = err('expired', 'Expired special quests cannot be newly completed');
        return;
      }
      if (live.completionCount >= live.maxCompletions) {
        outcome = err('limit_reached', 'Special quest completion limit reached');
        return;
      }

      const proofType = isProofType(attempt.proof_type) ? attempt.proof_type : 'none';
      const approvalNeeded = needsApproval(proofType, attempt.requires_approval === 1);

      if (proofType !== 'none') {
        const proof = input.proofSubmission?.trim() ?? '';
        if (!proof) {
          outcome = err('proof_missing', `Proof of type "${proofType}" is required`);
          return;
        }

        const claim: SQLiteRunResult = await txn.runAsync(
          `UPDATE special_quest_attempt
           SET status = 'awaiting_approval',
               proof_uri = ?,
               submitted_at = ?,
               rejection_reason = NULL
           WHERE id = ? AND status = 'pending'`,
          proof,
          new Date().toISOString(),
          attemptId
        );
        if (claim.changes === 0) {
          outcome = err('not_pending', 'Attempt was no longer pending');
          return;
        }
        outcome = { ok: true, kind: 'awaiting_approval', attemptId };
        return;
      }

      if (approvalNeeded) {
        const claim: SQLiteRunResult = await txn.runAsync(
          `UPDATE special_quest_attempt
           SET status = 'awaiting_approval', submitted_at = ?, rejection_reason = NULL
           WHERE id = ? AND status = 'pending'`,
          new Date().toISOString(),
          attemptId
        );
        if (claim.changes === 0) {
          outcome = err('not_pending', 'Attempt was no longer pending');
          return;
        }
        outcome = { ok: true, kind: 'awaiting_approval', attemptId };
        return;
      }

      const claimed = await claimAttemptRewards(txn, attempt, 'completed');
      if (!claimed.ok) {
        throw new SpecialQuestRollbackError(claimed);
      }
      outcome = {
        ok: true,
        kind: 'completed',
        attemptId,
        rewards: claimed.rewards,
      };
    });
  } catch (error) {
    if (error instanceof SpecialQuestRollbackError) {
      return error.engineError;
    }
    throw error;
  }

  return outcome;
}

/**
 * Parent approval for an already-submitted attempt.
 * Template expiry/deactivation does not void awaiting_approval submissions —
 * only new starts/completions are blocked by availability rules.
 */
export async function approveSpecialQuestAttempt(
  db: SQLiteDatabase,
  attemptId: number
): Promise<
  | { ok: true; kind: 'approved'; attemptId: number; rewards: QuestRewardsAwarded }
  | SpecialQuestEngineError
> {
  let outcome:
    | { ok: true; kind: 'approved'; attemptId: number; rewards: QuestRewardsAwarded }
    | SpecialQuestEngineError = err('attempt_not_found', 'Attempt not found');

  try {
    await withDbTransaction(db, async (txn) => {
      const attempt = await loadAttempt(txn, attemptId);
      if (!attempt) {
        outcome = err('attempt_not_found', `Attempt ${attemptId} not found`);
        return;
      }
      if (attempt.status !== 'awaiting_approval') {
        outcome = err(
          'approval_not_allowed',
          `Attempt is ${attempt.status}, expected awaiting_approval`
        );
        return;
      }

      const claimed = await claimAttemptRewards(txn, attempt, 'approved');
      if (!claimed.ok) {
        if (claimed.code === 'already_claimed') {
          outcome = claimed;
          return;
        }
        throw new SpecialQuestRollbackError(claimed);
      }
      outcome = {
        ok: true,
        kind: 'approved',
        attemptId,
        rewards: claimed.rewards,
      };
    });
  } catch (error) {
    if (error instanceof SpecialQuestRollbackError) {
      return error.engineError;
    }
    throw error;
  }

  return outcome;
}

export async function rejectSpecialQuestAttempt(
  db: SQLiteDatabase,
  attemptId: number,
  reason?: string
): Promise<{ ok: true; kind: 'rejected'; attemptId: number } | SpecialQuestEngineError> {
  const attempt = await loadAttempt(db, attemptId);
  if (!attempt) return err('attempt_not_found', `Attempt ${attemptId} not found`);
  if (attempt.status !== 'awaiting_approval') {
    return err('rejection_not_allowed', `Attempt is ${attempt.status}`);
  }
  if (attempt.rewards_claimed === 1) {
    return err('rejection_not_allowed', 'Rewards already claimed');
  }

  const claim: SQLiteRunResult = await db.runAsync(
    `UPDATE special_quest_attempt
     SET status = 'pending',
         proof_uri = NULL,
         submitted_at = NULL,
         rejection_reason = ?
     WHERE id = ? AND status = 'awaiting_approval' AND rewards_claimed = 0`,
    reason?.trim() || null,
    attemptId
  );
  if (claim.changes === 0) {
    return err('rejection_not_allowed', 'Attempt was no longer awaiting approval');
  }
  return { ok: true, kind: 'rejected', attemptId };
}

export async function listSpecialQuestAttempts(
  db: SQLiteDatabase
): Promise<SpecialQuestAttempt[]> {
  const rows = await db.getAllAsync<AttemptRow>(
    `SELECT id, special_quest_id, title, description, xp, gold, stat_rewards, proof_type,
            requires_approval, status, proof_uri, submitted_at, completed_at,
            rejection_reason, rewards_claimed, created_at
     FROM special_quest_attempt
     ORDER BY id DESC`
  );
  return rows.map(mapAttempt);
}

export async function getPendingSpecialQuestApprovals(
  db: SQLiteDatabase
): Promise<
  {
    id: number;
    specialQuestId: number;
    title: string;
    proofType: ProofType;
    proofUri: string | null;
    submittedAt: string | null;
    xp: number;
    gold: number;
  }[]
> {
  const rows = await db.getAllAsync<AttemptRow>(
    `SELECT id, special_quest_id, title, description, xp, gold, stat_rewards, proof_type,
            requires_approval, status, proof_uri, submitted_at, completed_at,
            rejection_reason, rewards_claimed, created_at
     FROM special_quest_attempt
     WHERE status = 'awaiting_approval'
     ORDER BY submitted_at ASC, id ASC`
  );
  return rows.map((row) => ({
    id: row.id,
    specialQuestId: row.special_quest_id,
    title: row.title,
    proofType: isProofType(row.proof_type) ? row.proof_type : 'none',
    proofUri: row.proof_uri,
    submittedAt: row.submitted_at,
    xp: row.xp,
    gold: row.gold,
  }));
}
