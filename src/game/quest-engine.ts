import type { SQLiteDatabase, SQLiteRunResult } from 'expo-sqlite';

import type { StatKey } from '@/constants/game';
import {
  assertNotFrozenForPlay,
  isDateClosed,
  refreshDayOutcomeAndStreakInTxn,
} from '@/game/daily-rollover-engine';
import {
  applyXpGain,
  parseQuestPayout,
  parseStatRewards,
} from '@/game/progression-engine';
import { getLocalDateString } from '@/utils/local-date';
import type {
  ApproveQuestResult,
  CompleteQuestInput,
  CompleteQuestResult,
  QuestEngineError,
  QuestRewardsAwarded,
  RejectQuestInput,
  RejectQuestResult,
  StatRewardMap,
} from '@/game/types';
import type { ProofType, QuestStatus, Stats } from '@/types/hunter';

type QuestWorkRow = {
  id: number;
  date: string;
  status: QuestStatus;
  proof_uri: string | null;
  submitted_at: string | null;
  rejection_reason: string | null;
  title: string;
  xp: number;
  gold: number;
  timer_seconds: number | null;
  proof_type: ProofType;
  stat_rewards: string;
};

type HunterWorkRow = {
  level: number;
  xp: number;
  gold: number;
};

type StatsWorkRow = {
  str: number;
  agi: number;
  vit: number;
  intel: number;
  discipline: number;
};

type ValidatedPayout = {
  xp: number;
  gold: number;
  stats: StatRewardMap;
};

class QuestEngineRollbackError extends Error {
  readonly engineError: QuestEngineError;

  constructor(engineError: QuestEngineError) {
    super(engineError.message);
    this.name = 'QuestEngineRollbackError';
    this.engineError = engineError;
  }
}

function err(
  code: QuestEngineError['code'],
  message: string,
  status?: QuestStatus
): QuestEngineError {
  return status != null ? { ok: false, code, message, status } : { ok: false, code, message };
}

function mapStatsRow(row: StatsWorkRow): Pick<Stats, StatKey> {
  return {
    str: row.str,
    agi: row.agi,
    vit: row.vit,
    int: row.intel,
    discipline: row.discipline,
  };
}

async function loadQuest(
  db: SQLiteDatabase,
  questId: number
): Promise<QuestWorkRow | null> {
  return db.getFirstAsync<QuestWorkRow>(
    `SELECT
       qi.id,
       qi.date,
       qi.status,
       qi.proof_uri,
       qi.submitted_at,
       qi.rejection_reason,
       qt.title,
       qt.xp,
       qt.gold,
       qt.timer_seconds,
       qt.proof_type,
       qt.stat_rewards
     FROM quest_instance qi
     INNER JOIN quest_template qt ON qt.id = qi.template_id
     WHERE qi.id = ?`,
    questId
  );
}

function requiresTimer(timerSeconds: number | null): boolean {
  return timerSeconds != null && timerSeconds > 0;
}

function validateQuestPayout(
  quest: QuestWorkRow
): { ok: true; payout: ValidatedPayout } | QuestEngineError {
  const payout = parseQuestPayout(quest.xp, quest.gold);
  if (!payout.ok) {
    return err('invalid_quest_rewards', payout.message);
  }

  const parsed = parseStatRewards(quest.stat_rewards);
  if (!parsed.ok) {
    return err('invalid_stat_rewards', parsed.message);
  }

  return {
    ok: true,
    payout: {
      xp: payout.xp,
      gold: payout.gold,
      stats: parsed.rewards,
    },
  };
}

export type AwardQuestRewardsResult =
  | { ok: true; rewards: QuestRewardsAwarded }
  | QuestEngineError;

/**
 * Shared XP / Gold / stat payout writer used by daily quests, bosses, and specials.
 * Callers must already hold a transaction and have conditionally claimed the payout.
 */
export async function awardQuestRewards(
  db: SQLiteDatabase,
  payout: ValidatedPayout
): Promise<AwardQuestRewardsResult> {
  const hunter = await db.getFirstAsync<HunterWorkRow>(
    'SELECT level, xp, gold FROM hunter WHERE id = 1'
  );
  const stats = await db.getFirstAsync<StatsWorkRow>(
    'SELECT str, agi, vit, intel, discipline FROM stats WHERE hunter_id = 1'
  );

  if (!hunter || !stats) {
    return err('hunter_not_found', 'Hunter or stats row is missing');
  }

  const progression = applyXpGain(hunter.level, hunter.xp, payout.xp);
  const nextGold = hunter.gold + payout.gold;

  const hunterUpdate: SQLiteRunResult = await db.runAsync(
    `UPDATE hunter
     SET level = ?, xp = ?, gold = ?
     WHERE id = 1`,
    progression.level,
    progression.xp,
    nextGold
  );

  if (hunterUpdate.changes === 0) {
    return err('claim_failed', 'Failed to update hunter rewards');
  }

  // `int` maps to SQLite column `intel`.
  const nextStats: StatsWorkRow = {
    str: stats.str + (payout.stats.str ?? 0),
    agi: stats.agi + (payout.stats.agi ?? 0),
    vit: stats.vit + (payout.stats.vit ?? 0),
    intel: stats.intel + (payout.stats.int ?? 0),
    discipline: stats.discipline + (payout.stats.discipline ?? 0),
  };

  const statsUpdate: SQLiteRunResult = await db.runAsync(
    `UPDATE stats
     SET str = ?, agi = ?, vit = ?, intel = ?, discipline = ?
     WHERE hunter_id = 1`,
    nextStats.str,
    nextStats.agi,
    nextStats.vit,
    nextStats.intel,
    nextStats.discipline
  );

  if (statsUpdate.changes === 0) {
    return err('claim_failed', 'Failed to update hunter stats');
  }

  return {
    ok: true,
    rewards: {
      xp: payout.xp,
      gold: payout.gold,
      stats: payout.stats,
      levelBefore: hunter.level,
      levelAfter: progression.level,
      xpAfter: progression.xp,
      levelsGained: progression.levelsGained,
      statsAfter: mapStatsRow(nextStats),
    },
  };
}

/**
 * Complete a pending quest.
 * Ordinary quests award rewards immediately.
 * Proof quests store proof and wait for parent approval (no rewards yet).
 * All status + reward writes happen in one exclusive SQLite transaction.
 */
export async function completeQuest(
  db: SQLiteDatabase,
  questId: number,
  input: CompleteQuestInput = {},
  today: string = getLocalDateString()
): Promise<CompleteQuestResult> {
  let outcome: CompleteQuestResult = err('quest_not_found', 'Quest not found');

  try {
    await db.withExclusiveTransactionAsync(async (txn) => {
      const freeze = await assertNotFrozenForPlay(txn, today);
      if (!freeze.ok) {
        outcome = err('frozen', freeze.message);
        return;
      }

      const quest = await loadQuest(txn, questId);
      if (!quest) {
        outcome = err('quest_not_found', `Quest ${questId} was not found`);
        return;
      }

      if (await isDateClosed(txn, quest.date)) {
        outcome = err('date_closed', `Quest date ${quest.date} is closed`);
        return;
      }

      if (quest.status !== 'pending') {
        outcome = err(
          'not_pending',
          `Quest is ${quest.status}, expected pending`,
          quest.status
        );
        return;
      }

      if (requiresTimer(quest.timer_seconds) && !input.timerCompleted) {
        outcome = err('timer_not_completed', 'Quest timer has not completed');
        return;
      }

      const validated = validateQuestPayout(quest);
      if (!validated.ok) {
        outcome = validated;
        return;
      }

      if (quest.proof_type !== 'none') {
        const proof = input.proofSubmission?.trim() ?? '';
        if (!proof) {
          outcome = err(
            'proof_missing',
            `Proof of type "${quest.proof_type}" is required`
          );
          return;
        }

        const submittedAt = new Date().toISOString();
        const claim: SQLiteRunResult = await txn.runAsync(
          `UPDATE quest_instance
           SET status = 'awaiting_approval',
               proof_uri = ?,
               submitted_at = ?,
               rejection_reason = NULL
           WHERE id = ? AND status = 'pending'`,
          proof,
          submittedAt,
          questId
        );

        if (claim.changes === 0) {
          outcome = err(
            'not_pending',
            'Quest was no longer pending when submitting proof',
            'pending'
          );
          return;
        }

        // No XP / Gold / stats awarded until parent approval.
        await refreshDayOutcomeAndStreakInTxn(txn, quest.date);

        outcome = {
          ok: true,
          kind: 'awaiting_approval',
          questId,
          proofUri: proof,
        };
        return;
      }

      const claim: SQLiteRunResult = await txn.runAsync(
        `UPDATE quest_instance
         SET status = 'completed', completed_at = ?
         WHERE id = ? AND status = 'pending'`,
        new Date().toISOString(),
        questId
      );

      if (claim.changes === 0) {
        outcome = err(
          'not_pending',
          'Quest was no longer pending when completing',
          'pending'
        );
        return;
      }

      const awarded = await awardQuestRewards(txn, validated.payout);
      if (!awarded.ok) {
        throw new QuestEngineRollbackError(awarded);
      }

      // Keep historical daily_outcome/streak in sync if this date already closed.
      await refreshDayOutcomeAndStreakInTxn(txn, quest.date);

      outcome = {
        ok: true,
        kind: 'completed',
        questId,
        rewards: awarded.rewards,
      };
    });
  } catch (error) {
    if (error instanceof QuestEngineRollbackError) {
      return error.engineError;
    }
    throw error;
  }

  return outcome;
}

/**
 * Parent approval for a proof quest. Awards XP/Gold/stats exactly once.
 */
export async function approveQuest(
  db: SQLiteDatabase,
  questId: number
): Promise<ApproveQuestResult> {
  let outcome: ApproveQuestResult = err('quest_not_found', 'Quest not found');

  try {
    await db.withExclusiveTransactionAsync(async (txn) => {
      const quest = await loadQuest(txn, questId);
      if (!quest) {
        outcome = err('quest_not_found', `Quest ${questId} was not found`);
        return;
      }

      if (quest.status !== 'awaiting_approval') {
        outcome = err(
          'approval_not_allowed',
          `Quest is ${quest.status}, expected awaiting_approval`,
          quest.status
        );
        return;
      }

      const validated = validateQuestPayout(quest);
      if (!validated.ok) {
        outcome = validated;
        return;
      }

      const claim: SQLiteRunResult = await txn.runAsync(
        `UPDATE quest_instance
         SET status = 'approved', completed_at = ?
         WHERE id = ? AND status = 'awaiting_approval'`,
        new Date().toISOString(),
        questId
      );

      if (claim.changes === 0) {
        outcome = err(
          'approval_not_allowed',
          'Quest was no longer awaiting approval',
          'awaiting_approval'
        );
        return;
      }

      const awarded = await awardQuestRewards(txn, validated.payout);
      if (!awarded.ok) {
        throw new QuestEngineRollbackError(awarded);
      }

      // Late approval may flip a historical failed day to success.
      await refreshDayOutcomeAndStreakInTxn(txn, quest.date);

      outcome = {
        ok: true,
        kind: 'approved',
        questId,
        rewards: awarded.rewards,
      };
    });
  } catch (error) {
    if (error instanceof QuestEngineRollbackError) {
      return error.engineError;
    }
    throw error;
  }

  return outcome;
}

/**
 * Parent rejection: return quest to pending so the Hunter can try again.
 * Clears proof_uri / submitted_at so retries cannot reuse stale proof.
 * Optional rejection_reason is stored for the hunter. Awards nothing.
 */
export async function rejectQuest(
  db: SQLiteDatabase,
  questId: number,
  input: RejectQuestInput = {}
): Promise<RejectQuestResult> {
  let outcome: RejectQuestResult = err('quest_not_found', 'Quest not found');

  await db.withExclusiveTransactionAsync(async (txn) => {
    const quest = await loadQuest(txn, questId);
    if (!quest) {
      outcome = err('quest_not_found', `Quest ${questId} was not found`);
      return;
    }

    if (quest.status !== 'awaiting_approval') {
      outcome = err(
        'rejection_not_allowed',
        `Quest is ${quest.status}, expected awaiting_approval`,
        quest.status
      );
      return;
    }

    const reason = input.reason?.trim() ? input.reason.trim() : null;

    const claim: SQLiteRunResult = await txn.runAsync(
      `UPDATE quest_instance
       SET status = 'pending',
           proof_uri = NULL,
           submitted_at = NULL,
           rejection_reason = ?
       WHERE id = ? AND status = 'awaiting_approval'`,
      reason,
      questId
    );

    if (claim.changes === 0) {
      outcome = err(
        'rejection_not_allowed',
        'Quest was no longer awaiting approval',
        'awaiting_approval'
      );
      return;
    }

    await refreshDayOutcomeAndStreakInTxn(txn, quest.date);

    outcome = {
      ok: true,
      kind: 'rejected',
      questId,
      proofUri: null,
      rejectionReason: reason,
    };
  });

  return outcome;
}
