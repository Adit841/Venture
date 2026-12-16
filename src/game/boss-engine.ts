import type { SQLiteDatabase, SQLiteRunResult } from 'expo-sqlite';

import { TEXT_LIMITS } from '@/constants/safety';
import { withDbTransaction } from '@/db/with-db-transaction';
import { assertNotFrozenForPlay } from '@/game/daily-rollover-engine';
import { awardQuestRewards } from '@/game/quest-engine';
import { parseQuestPayout, parseStatRewards } from '@/game/progression-engine';
import {
  validateExerciseBenchmark,
  validateSafeRewards,
  validateSafeText,
} from '@/game/safety-engine';
import type { QuestRewardsAwarded, StatRewardMap } from '@/game/types';
import type {
  BossConfig,
  BossLifecycleState,
  BossObjective,
  BossObjectiveProgress,
  BossObjectiveStatus,
  BossObjectiveType,
  WeeklyBoss,
  WeeklyBossStatus,
} from '@/types/hunter';
import {
  addLocalDays,
  compareLocalDates,
  getLocalDateString,
  isLocalDateInRange,
  startOfLocalWeek,
} from '@/utils/local-date';

export type BossEngineErrorCode =
  | 'boss_not_found'
  | 'config_not_found'
  | 'invalid_input'
  | 'invalid_rewards'
  | 'invalid_stat_rewards'
  | 'duplicate_week'
  | 'not_active'
  | 'objective_not_found'
  | 'objective_not_pending'
  | 'benchmark_not_met'
  | 'approval_not_allowed'
  | 'rejection_not_allowed'
  | 'already_claimed'
  | 'claim_failed'
  | 'hunter_not_found'
  | 'frozen';

export type BossEngineError = {
  ok: false;
  code: BossEngineErrorCode;
  message: string;
};

export type BossObjectiveInput = {
  title: string;
  description?: string;
  objectiveType: BossObjectiveType;
  questTemplateId?: number | null;
  benchmarkValue?: number | null;
  benchmarkUnit?: string;
  targetCount?: number;
  sortOrder?: number;
};

export type UpsertBossConfigInput = {
  weekStart: string;
  title: string;
  description?: string;
  icon?: string | null;
  startDate?: string;
  endDate?: string;
  xp: number;
  gold: number;
  statRewards?: string;
  requiresApproval?: boolean;
  active?: boolean;
  objectives: BossObjectiveInput[];
};

type ValidatedPayout = {
  xp: number;
  gold: number;
  stats: StatRewardMap;
};

class BossEngineRollbackError extends Error {
  readonly engineError: BossEngineError;

  constructor(engineError: BossEngineError) {
    super(engineError.message);
    this.name = 'BossEngineRollbackError';
    this.engineError = engineError;
  }
}

function err(code: BossEngineErrorCode, message: string): BossEngineError {
  return { ok: false, code, message };
}

function isObjectiveType(value: string): value is BossObjectiveType {
  return value === 'quest_template' || value === 'benchmark' || value === 'custom';
}

function isClearedObjective(status: BossObjectiveStatus): boolean {
  return status === 'completed' || status === 'approved';
}

function isTerminalBossStatus(status: WeeklyBossStatus): boolean {
  return (
    status === 'completed' ||
    status === 'approved' ||
    status === 'defeated' ||
    status === 'expired'
  );
}

export function deriveBossLifecycle(
  boss: {
    startDate: string;
    endDate: string;
    status: WeeklyBossStatus;
    rewardsClaimed: boolean;
  },
  today: string = getLocalDateString()
): BossLifecycleState {
  if (
    boss.rewardsClaimed ||
    boss.status === 'completed' ||
    boss.status === 'approved' ||
    boss.status === 'defeated'
  ) {
    return 'completed';
  }
  // Outstanding parent review survives the end date; expiry must not hide or void it.
  if (boss.status === 'awaiting_approval') {
    return 'awaiting_approval';
  }
  if (boss.status === 'expired' || compareLocalDates(today, boss.endDate) > 0) {
    return 'expired';
  }
  if (compareLocalDates(today, boss.startDate) < 0) {
    return 'upcoming';
  }
  return 'active';
}

function validatePayout(xp: number, gold: number, statRewards: string):
  | { ok: true; payout: ValidatedPayout }
  | BossEngineError {
  const payout = parseQuestPayout(xp, gold);
  if (!payout.ok) {
    return err('invalid_rewards', payout.message);
  }
  const stats = parseStatRewards(statRewards);
  if (!stats.ok) {
    return err('invalid_stat_rewards', stats.message);
  }
  return { ok: true, payout: { xp: payout.xp, gold: payout.gold, stats: stats.rewards } };
}

function validateObjectiveInput(
  objective: BossObjectiveInput,
  index: number
): BossEngineError | null {
  const title = objective.title?.trim() ?? '';
  if (!title) {
    return err('invalid_input', `Objective ${index + 1} needs a title`);
  }
  if (!isObjectiveType(objective.objectiveType)) {
    return err('invalid_input', `Objective ${index + 1} has an invalid type`);
  }
  if (objective.objectiveType === 'quest_template' && objective.questTemplateId == null) {
    return err('invalid_input', `Objective "${title}" must reference a quest template`);
  }
  if (objective.objectiveType === 'benchmark') {
    const value = objective.benchmarkValue;
    if (value == null || typeof value !== 'number' || !(value > 0) || !Number.isFinite(value)) {
      return err('invalid_input', `Objective "${title}" needs a positive benchmark`);
    }
    const unit = objective.benchmarkUnit?.trim() ?? '';
    if (!unit) {
      return err('invalid_input', `Objective "${title}" needs a benchmark unit`);
    }
    const safe = validateExerciseBenchmark(value, unit);
    if (!safe.ok) {
      return err('invalid_input', `Objective "${title}": ${safe.message}`);
    }
  }
  const targetCount = objective.targetCount ?? 1;
  if (!Number.isInteger(targetCount) || targetCount < 1 || targetCount > 100) {
    return err('invalid_input', `Objective "${title}" target_count must be 1–100`);
  }
  return null;
}

type BossConfigRow = {
  id: number;
  week_start: string;
  title: string;
  description: string;
  icon: string | null;
  start_date: string;
  end_date: string;
  xp: number;
  gold: number;
  stat_rewards: string;
  requires_approval: number;
  active: number;
  created_at: string;
  updated_at: string;
};

type BossObjectiveRow = {
  id: number;
  boss_config_id: number;
  sort_order: number;
  title: string;
  description: string;
  objective_type: string;
  quest_template_id: number | null;
  benchmark_value: number | null;
  benchmark_unit: string;
  target_count: number;
};

type WeeklyBossRow = {
  id: number;
  week_start: string;
  title: string;
  description: string | null;
  icon: string | null;
  target: number;
  xp: number;
  gold: number;
  status: string;
  start_date: string | null;
  end_date: string | null;
  stat_rewards: string | null;
  requires_approval: number | null;
  proof_uri: string | null;
  submitted_at: string | null;
  rejection_reason: string | null;
  rewards_claimed: number | null;
  completed_at: string | null;
  boss_config_id: number | null;
};

type ProgressRow = {
  id: number;
  boss_id: number;
  objective_id: number | null;
  sort_order: number;
  title: string;
  description: string;
  objective_type: string;
  quest_template_id: number | null;
  benchmark_value: number | null;
  benchmark_unit: string;
  target_count: number;
  status: string;
  progress_value: number;
  proof_uri: string | null;
  submitted_at: string | null;
  completed_at: string | null;
  rejection_reason: string | null;
};

function mapObjective(row: BossObjectiveRow): BossObjective {
  return {
    id: row.id,
    bossConfigId: row.boss_config_id,
    sortOrder: row.sort_order,
    title: row.title,
    description: row.description,
    objectiveType: isObjectiveType(row.objective_type) ? row.objective_type : 'custom',
    questTemplateId: row.quest_template_id,
    benchmarkValue: row.benchmark_value,
    benchmarkUnit: row.benchmark_unit,
    targetCount: row.target_count,
  };
}

function mapProgress(row: ProgressRow): BossObjectiveProgress {
  return {
    id: row.id,
    bossId: row.boss_id,
    objectiveId: row.objective_id,
    sortOrder: row.sort_order,
    title: row.title,
    description: row.description,
    objectiveType: isObjectiveType(row.objective_type) ? row.objective_type : 'custom',
    questTemplateId: row.quest_template_id,
    benchmarkValue: row.benchmark_value,
    benchmarkUnit: row.benchmark_unit,
    targetCount: row.target_count,
    status: row.status as BossObjectiveStatus,
    progressValue: row.progress_value,
    proofUri: row.proof_uri,
    submittedAt: row.submitted_at,
    completedAt: row.completed_at,
    rejectionReason: row.rejection_reason,
  };
}

function mapBoss(row: WeeklyBossRow, objectives: BossObjectiveProgress[], today: string): WeeklyBoss {
  const startDate = row.start_date && row.start_date.length > 0 ? row.start_date : row.week_start;
  const endDate =
    row.end_date && row.end_date.length > 0 ? row.end_date : addLocalDays(row.week_start, 6);
  const status = row.status as WeeklyBossStatus;
  const rewardsClaimed = (row.rewards_claimed ?? 0) === 1;
  const completed = objectives.filter((o) => isClearedObjective(o.status)).length;
  const total = objectives.length;
  const lifecycle = deriveBossLifecycle(
    { startDate, endDate, status, rewardsClaimed },
    today
  );

  return {
    id: row.id,
    weekStart: row.week_start,
    title: row.title,
    description: row.description ?? '',
    icon: row.icon,
    target: row.target,
    xp: row.xp,
    gold: row.gold,
    statRewards: row.stat_rewards ?? '{}',
    startDate,
    endDate,
    requiresApproval: (row.requires_approval ?? 0) === 1,
    status,
    rewardsClaimed,
    completedAt: row.completed_at,
    proofUri: row.proof_uri,
    submittedAt: row.submitted_at,
    rejectionReason: row.rejection_reason,
    bossConfigId: row.boss_config_id,
    lifecycle,
    objectivesCompleted: completed,
    objectivesTotal: total,
    progressPercent: total > 0 ? Math.round((completed / total) * 100) : 0,
    objectives,
  };
}

async function loadConfigObjectives(
  db: SQLiteDatabase,
  configId: number
): Promise<BossObjectiveRow[]> {
  return db.getAllAsync<BossObjectiveRow>(
    `SELECT id, boss_config_id, sort_order, title, description, objective_type,
            quest_template_id, benchmark_value, benchmark_unit, target_count
     FROM boss_objective
     WHERE boss_config_id = ?
     ORDER BY sort_order ASC, id ASC`,
    configId
  );
}

async function loadBossProgress(db: SQLiteDatabase, bossId: number): Promise<ProgressRow[]> {
  return db.getAllAsync<ProgressRow>(
    `SELECT id, boss_id, objective_id, sort_order, title, description, objective_type,
            quest_template_id, benchmark_value, benchmark_unit, target_count, status,
            progress_value, proof_uri, submitted_at, completed_at, rejection_reason
     FROM boss_objective_progress
     WHERE boss_id = ?
     ORDER BY sort_order ASC, id ASC`,
    bossId
  );
}

async function loadBossRow(db: SQLiteDatabase, bossId: number): Promise<WeeklyBossRow | null> {
  return db.getFirstAsync<WeeklyBossRow>(
    `SELECT id, week_start, title, description, icon, target, xp, gold, status,
            start_date, end_date, stat_rewards, requires_approval, proof_uri,
            submitted_at, rejection_reason, rewards_claimed, completed_at, boss_config_id
     FROM weekly_boss WHERE id = ?`,
    bossId
  );
}

export async function getBossConfig(
  db: SQLiteDatabase,
  configId: number
): Promise<BossConfig | null> {
  const row = await db.getFirstAsync<BossConfigRow>(
    `SELECT id, week_start, title, description, icon, start_date, end_date, xp, gold,
            stat_rewards, requires_approval, active, created_at, updated_at
     FROM boss_config WHERE id = ?`,
    configId
  );
  if (!row) return null;
  const objectives = await loadConfigObjectives(db, configId);
  return {
    id: row.id,
    weekStart: row.week_start,
    title: row.title,
    description: row.description,
    icon: row.icon,
    startDate: row.start_date,
    endDate: row.end_date,
    xp: row.xp,
    gold: row.gold,
    statRewards: row.stat_rewards,
    requiresApproval: row.requires_approval === 1,
    active: row.active === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    objectives: objectives.map(mapObjective),
  };
}

export async function listBossConfigs(db: SQLiteDatabase): Promise<BossConfig[]> {
  const rows = await db.getAllAsync<BossConfigRow>(
    `SELECT id, week_start, title, description, icon, start_date, end_date, xp, gold,
            stat_rewards, requires_approval, active, created_at, updated_at
     FROM boss_config
     ORDER BY week_start DESC, id DESC`
  );
  const configs: BossConfig[] = [];
  for (const row of rows) {
    const objectives = await loadConfigObjectives(db, row.id);
    configs.push({
      id: row.id,
      weekStart: row.week_start,
      title: row.title,
      description: row.description,
      icon: row.icon,
      startDate: row.start_date,
      endDate: row.end_date,
      xp: row.xp,
      gold: row.gold,
      statRewards: row.stat_rewards,
      requiresApproval: row.requires_approval === 1,
      active: row.active === 1,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      objectives: objectives.map(mapObjective),
    });
  }
  return configs;
}

export async function createBossConfig(
  db: SQLiteDatabase,
  input: UpsertBossConfigInput
): Promise<{ ok: true; kind: 'created'; configId: number } | BossEngineError> {
  const title = input.title?.trim() ?? '';
  const description = input.description?.trim() ?? '';
  const textOk = validateSafeText(title, description);
  if (!textOk.ok) return err('invalid_input', textOk.message);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.weekStart)) {
    return err('invalid_input', 'week_start must be YYYY-MM-DD');
  }

  const weekStart = startOfLocalWeek(input.weekStart);
  const startDate = input.startDate ?? weekStart;
  const endDate = input.endDate ?? addLocalDays(weekStart, 6);
  if (compareLocalDates(endDate, startDate) < 0) {
    return err('invalid_input', 'end_date must be on or after start_date');
  }

  const rewardOk = validateSafeRewards(input.xp, input.gold);
  if (!rewardOk.ok) return err('invalid_rewards', rewardOk.message);

  const statRewards = input.statRewards ?? '{}';
  const payout = validatePayout(input.xp, input.gold, statRewards);
  if (!payout.ok) return payout;

  if (!input.objectives?.length) {
    return err('invalid_input', 'Boss needs at least one objective');
  }
  for (let i = 0; i < input.objectives.length; i += 1) {
    const objectiveError = validateObjectiveInput(input.objectives[i], i);
    if (objectiveError) return objectiveError;
  }

  const existing = await db.getFirstAsync<{ id: number }>(
    `SELECT id FROM boss_config WHERE week_start = ? LIMIT 1`,
    weekStart
  );
  if (existing) {
    return err('duplicate_week', `A boss is already configured for week ${weekStart}`);
  }

  const now = new Date().toISOString();
  let configId = 0;

  try {
    await withDbTransaction(db, async (txn) => {
      const insert = await txn.runAsync(
        `INSERT INTO boss_config
          (week_start, title, description, icon, start_date, end_date, xp, gold,
           stat_rewards, requires_approval, active, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        weekStart,
        title,
        description,
        input.icon ?? null,
        startDate,
        endDate,
        payout.payout.xp,
        payout.payout.gold,
        statRewards,
        input.requiresApproval ? 1 : 0,
        input.active === false ? 0 : 1,
        now,
        now
      );
      configId = Number(insert.lastInsertRowId);

      for (let i = 0; i < input.objectives.length; i += 1) {
        const objective = input.objectives[i];
        if ((objective.title?.trim() ?? '').length > TEXT_LIMITS.titleMaxChars) {
          throw new BossEngineRollbackError(
            err('invalid_input', `Objective title max ${TEXT_LIMITS.titleMaxChars} characters`)
          );
        }
        await txn.runAsync(
          `INSERT INTO boss_objective
            (boss_config_id, sort_order, title, description, objective_type,
             quest_template_id, benchmark_value, benchmark_unit, target_count)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          configId,
          objective.sortOrder ?? i,
          objective.title.trim(),
          objective.description?.trim() ?? '',
          objective.objectiveType,
          objective.questTemplateId ?? null,
          objective.benchmarkValue ?? null,
          objective.benchmarkUnit?.trim() ?? '',
          objective.targetCount ?? 1
        );
      }
    });
  } catch (error) {
    if (error instanceof BossEngineRollbackError) {
      return error.engineError;
    }
    const message = error instanceof Error ? error.message : 'Failed to create boss';
    if (message.toLowerCase().includes('unique')) {
      return err('duplicate_week', `A boss is already configured for week ${weekStart}`);
    }
    throw error;
  }

  return { ok: true, kind: 'created', configId };
}

export async function updateBossConfig(
  db: SQLiteDatabase,
  configId: number,
  input: UpsertBossConfigInput
): Promise<{ ok: true; kind: 'updated'; configId: number } | BossEngineError> {
  const existing = await getBossConfig(db, configId);
  if (!existing) return err('config_not_found', `Boss config ${configId} not found`);

  const title = input.title?.trim() ?? '';
  const description = input.description?.trim() ?? '';
  const textOk = validateSafeText(title, description);
  if (!textOk.ok) return err('invalid_input', textOk.message);

  const weekStart = startOfLocalWeek(input.weekStart);
  const startDate = input.startDate ?? weekStart;
  const endDate = input.endDate ?? addLocalDays(weekStart, 6);
  if (compareLocalDates(endDate, startDate) < 0) {
    return err('invalid_input', 'end_date must be on or after start_date');
  }

  const rewardOk = validateSafeRewards(input.xp, input.gold);
  if (!rewardOk.ok) return err('invalid_rewards', rewardOk.message);

  const statRewards = input.statRewards ?? '{}';
  const payout = validatePayout(input.xp, input.gold, statRewards);
  if (!payout.ok) return payout;

  if (!input.objectives?.length) {
    return err('invalid_input', 'Boss needs at least one objective');
  }
  for (let i = 0; i < input.objectives.length; i += 1) {
    const objectiveError = validateObjectiveInput(input.objectives[i], i);
    if (objectiveError) return objectiveError;
  }

  if (weekStart !== existing.weekStart) {
    const clash = await db.getFirstAsync<{ id: number }>(
      `SELECT id FROM boss_config WHERE week_start = ? AND id != ? LIMIT 1`,
      weekStart,
      configId
    );
    if (clash) {
      return err('duplicate_week', `A boss is already configured for week ${weekStart}`);
    }
  }

  const now = new Date().toISOString();
  await withDbTransaction(db, async (txn) => {
    await txn.runAsync(
      `UPDATE boss_config
       SET week_start = ?, title = ?, description = ?, icon = ?, start_date = ?, end_date = ?,
           xp = ?, gold = ?, stat_rewards = ?, requires_approval = ?, active = ?, updated_at = ?
       WHERE id = ?`,
      weekStart,
      title,
      description,
      input.icon ?? null,
      startDate,
      endDate,
      payout.payout.xp,
      payout.payout.gold,
      statRewards,
      input.requiresApproval ? 1 : 0,
      input.active === false ? 0 : 1,
      now,
      configId
    );

    // Replace config objectives only. Materialized boss_objective_progress snapshots stay intact.
    await txn.runAsync(`DELETE FROM boss_objective WHERE boss_config_id = ?`, configId);
    for (let i = 0; i < input.objectives.length; i += 1) {
      const objective = input.objectives[i];
      await txn.runAsync(
        `INSERT INTO boss_objective
          (boss_config_id, sort_order, title, description, objective_type,
           quest_template_id, benchmark_value, benchmark_unit, target_count)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        configId,
        objective.sortOrder ?? i,
        objective.title.trim(),
        objective.description?.trim() ?? '',
        objective.objectiveType,
        objective.questTemplateId ?? null,
        objective.benchmarkValue ?? null,
        objective.benchmarkUnit?.trim() ?? '',
        objective.targetCount ?? 1
      );
    }
  });

  return { ok: true, kind: 'updated', configId };
}

async function materializeBossFromConfig(
  db: SQLiteDatabase,
  config: BossConfig
): Promise<number> {
  const existing = await db.getFirstAsync<{ id: number }>(
    `SELECT id FROM weekly_boss WHERE week_start = ? LIMIT 1`,
    config.weekStart
  );
  if (existing) {
    // Never re-insert objectives for an already-materialized week.
    return existing.id;
  }

  let bossId = 0;
  try {
    await withDbTransaction(db, async (txn) => {
      // Re-check inside the transaction to close the concurrent materialize race.
      const raced = await txn.getFirstAsync<{ id: number }>(
        `SELECT id FROM weekly_boss WHERE week_start = ? LIMIT 1`,
        config.weekStart
      );
      if (raced) {
        bossId = raced.id;
        return;
      }

      const insert = await txn.runAsync(
        `INSERT INTO weekly_boss
          (week_start, title, target, xp, gold, status, description, icon, start_date, end_date,
           stat_rewards, requires_approval, rewards_claimed, boss_config_id)
         VALUES (?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, 0, ?)`,
        config.weekStart,
        config.title,
        config.objectives.length,
        config.xp,
        config.gold,
        config.description,
        config.icon,
        config.startDate,
        config.endDate,
        config.statRewards,
        config.requiresApproval ? 1 : 0,
        config.id
      );
      bossId = Number(insert.lastInsertRowId);

      for (const objective of config.objectives) {
        await txn.runAsync(
          `INSERT INTO boss_objective_progress
            (boss_id, objective_id, sort_order, title, description, objective_type,
             quest_template_id, benchmark_value, benchmark_unit, target_count, status, progress_value)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 0)`,
          bossId,
          objective.id,
          objective.sortOrder,
          objective.title,
          objective.description,
          objective.objectiveType,
          objective.questTemplateId,
          objective.benchmarkValue,
          objective.benchmarkUnit,
          objective.targetCount
        );
      }
    });
  } catch (error) {
    const message = error instanceof Error ? error.message.toLowerCase() : '';
    if (message.includes('unique')) {
      const afterRace = await db.getFirstAsync<{ id: number }>(
        `SELECT id FROM weekly_boss WHERE week_start = ? LIMIT 1`,
        config.weekStart
      );
      if (afterRace) {
        return afterRace.id;
      }
    }
    throw error;
  }

  return bossId;
}

async function syncQuestTemplateObjectives(
  db: SQLiteDatabase,
  boss: WeeklyBossRow,
  progressRows: ProgressRow[]
): Promise<void> {
  const startDate =
    boss.start_date && boss.start_date.length > 0 ? boss.start_date : boss.week_start;
  const endDate =
    boss.end_date && boss.end_date.length > 0 ? boss.end_date : addLocalDays(boss.week_start, 6);

  for (const row of progressRows) {
    if (row.objective_type !== 'quest_template' || row.quest_template_id == null) {
      continue;
    }
    if (isClearedObjective(row.status as BossObjectiveStatus)) {
      continue;
    }

    const countRow = await db.getFirstAsync<{ total: number }>(
      `SELECT COUNT(*) AS total FROM quest_instance
       WHERE template_id = ?
         AND date >= ? AND date <= ?
         AND status IN ('completed', 'approved')`,
      row.quest_template_id,
      startDate,
      endDate
    );
    const total = countRow?.total ?? 0;
    const done = total >= row.target_count;
    await db.runAsync(
      `UPDATE boss_objective_progress
       SET progress_value = ?,
           status = CASE WHEN ? THEN 'completed' ELSE status END,
           completed_at = CASE WHEN ? THEN COALESCE(completed_at, ?) ELSE completed_at END
       WHERE id = ? AND status = 'pending'`,
      total,
      done ? 1 : 0,
      done ? 1 : 0,
      new Date().toISOString(),
      row.id
    );
  }
}

async function maybeAdvanceBossAfterObjectives(
  db: SQLiteDatabase,
  bossId: number
): Promise<
  | { ok: true; kind: 'pending' | 'awaiting_approval' | 'completed'; rewards?: QuestRewardsAwarded }
  | BossEngineError
> {
  const boss = await loadBossRow(db, bossId);
  if (!boss) return err('boss_not_found', `Boss ${bossId} not found`);

  if (boss.rewards_claimed === 1 || isTerminalBossStatus(boss.status as WeeklyBossStatus)) {
    return { ok: true, kind: boss.rewards_claimed === 1 ? 'completed' : 'pending' };
  }

  const progress = await loadBossProgress(db, bossId);
  if (progress.length === 0) {
    return { ok: true, kind: 'pending' };
  }
  if (!progress.every((row) => isClearedObjective(row.status as BossObjectiveStatus))) {
    return { ok: true, kind: 'pending' };
  }

  const requiresApproval = (boss.requires_approval ?? 0) === 1;
  if (requiresApproval) {
    if (boss.status === 'awaiting_approval') {
      return { ok: true, kind: 'awaiting_approval' };
    }
    const claim: SQLiteRunResult = await db.runAsync(
      `UPDATE weekly_boss
       SET status = 'awaiting_approval', submitted_at = ?
       WHERE id = ? AND status NOT IN ('awaiting_approval', 'completed', 'approved', 'defeated', 'expired')
         AND rewards_claimed = 0`,
      new Date().toISOString(),
      bossId
    );
    if (claim.changes === 0) {
      return { ok: true, kind: 'awaiting_approval' };
    }
    return { ok: true, kind: 'awaiting_approval' };
  }

  return claimBossRewards(db, bossId, 'completed');
}

async function claimBossRewards(
  db: SQLiteDatabase,
  bossId: number,
  nextStatus: 'completed' | 'approved'
): Promise<
  | { ok: true; kind: 'completed'; rewards: QuestRewardsAwarded }
  | BossEngineError
> {
  const boss = await loadBossRow(db, bossId);
  if (!boss) return err('boss_not_found', `Boss ${bossId} not found`);

  // Incomplete/expired bosses cannot newly earn rewards. Approval path is allowed
  // while status is awaiting_approval even after end_date (expiry preserves that status).
  if (boss.status === 'expired') {
    return err('not_active', 'Expired bosses cannot earn rewards');
  }
  if (nextStatus === 'approved' && boss.status !== 'awaiting_approval') {
    return err('approval_not_allowed', `Boss is ${boss.status}, expected awaiting_approval`);
  }
  if (nextStatus === 'completed' && boss.status === 'awaiting_approval') {
    return err('approval_not_allowed', 'Boss requires parent approval before rewards');
  }

  const progress = await loadBossProgress(db, bossId);
  if (
    progress.length === 0 ||
    !progress.every((row) => isClearedObjective(row.status as BossObjectiveStatus))
  ) {
    return err('not_active', 'Boss rewards require every objective to be complete');
  }

  const payout = validatePayout(boss.xp, boss.gold, boss.stat_rewards ?? '{}');
  if (!payout.ok) return payout;

  const claim: SQLiteRunResult = await db.runAsync(
    `UPDATE weekly_boss
     SET status = ?, rewards_claimed = 1, completed_at = COALESCE(completed_at, ?)
     WHERE id = ? AND rewards_claimed = 0`,
    nextStatus,
    new Date().toISOString(),
    bossId
  );

  if (claim.changes === 0) {
    return err('already_claimed', 'Boss rewards were already claimed');
  }

  const awarded = await awardQuestRewards(db, payout.payout);
  if (!awarded.ok) {
    throw new BossEngineRollbackError(err(awarded.code as BossEngineErrorCode, awarded.message));
  }

  return { ok: true, kind: 'completed', rewards: awarded.rewards };
}

/**
 * Expire unfinished bosses past end_date. Never removes previously claimed rewards.
 */
export async function expireElapsedBosses(
  db: SQLiteDatabase,
  today: string = getLocalDateString()
): Promise<void> {
  await db.runAsync(
    `UPDATE weekly_boss
     SET status = 'expired'
     WHERE rewards_claimed = 0
       AND status NOT IN ('completed', 'approved', 'defeated', 'expired', 'awaiting_approval')
       AND end_date IS NOT NULL
       AND end_date < ?`,
    today
  );
}

/**
 * Ensure the configured week has a single materialized boss instance and sync progress.
 */
export async function ensureWeeklyBossState(
  db: SQLiteDatabase,
  today: string = getLocalDateString()
): Promise<WeeklyBoss | null> {
  await expireElapsedBosses(db, today);

  const weekStart = startOfLocalWeek(today);
  const configRow = await db.getFirstAsync<BossConfigRow>(
    `SELECT id, week_start, title, description, icon, start_date, end_date, xp, gold,
            stat_rewards, requires_approval, active, created_at, updated_at
     FROM boss_config
     WHERE week_start = ? AND active = 1
     LIMIT 1`,
    weekStart
  );

  if (configRow) {
    const config = await getBossConfig(db, configRow.id);
    if (config) {
      await materializeBossFromConfig(db, config);
    }
  }

  const bossRow = await db.getFirstAsync<WeeklyBossRow>(
    `SELECT id, week_start, title, description, icon, target, xp, gold, status,
            start_date, end_date, stat_rewards, requires_approval, proof_uri,
            submitted_at, rejection_reason, rewards_claimed, completed_at, boss_config_id
     FROM weekly_boss
     WHERE week_start = ?
     LIMIT 1`,
    weekStart
  );

  // Also surface the nearest active/upcoming boss if current week has none.
  const row =
    bossRow ??
    (await db.getFirstAsync<WeeklyBossRow>(
      `SELECT id, week_start, title, description, icon, target, xp, gold, status,
              start_date, end_date, stat_rewards, requires_approval, proof_uri,
              submitted_at, rejection_reason, rewards_claimed, completed_at, boss_config_id
       FROM weekly_boss
       WHERE end_date >= ? OR (end_date IS NULL AND week_start >= ?)
       ORDER BY week_start ASC, id ASC
       LIMIT 1`,
      today,
      weekStart
    ));

  if (!row) return null;

  // Sync + possible payout must share one transaction so rewards_claimed cannot
  // stick without XP/Gold/stats (and the reverse cannot happen either).
  try {
    await withDbTransaction(db, async (txn) => {
      await syncQuestTemplateObjectives(txn, row, await loadBossProgress(txn, row.id));
      const advanced = await maybeAdvanceBossAfterObjectives(txn, row.id);
      if (!advanced.ok) {
        throw new BossEngineRollbackError(advanced);
      }
    });
  } catch (error) {
    // Keep the board readable if a payout race fails; next focus retries sync.
    if (!(error instanceof BossEngineRollbackError)) {
      throw error;
    }
  }

  const fresh = await loadBossRow(db, row.id);
  if (!fresh) return null;
  const progress = (await loadBossProgress(db, row.id)).map(mapProgress);
  return mapBoss(fresh, progress, today);
}

export async function getWeeklyBossById(
  db: SQLiteDatabase,
  bossId: number,
  today: string = getLocalDateString()
): Promise<WeeklyBoss | null> {
  const row = await loadBossRow(db, bossId);
  if (!row) return null;
  const progress = (await loadBossProgress(db, bossId)).map(mapProgress);
  return mapBoss(row, progress, today);
}

export async function listWeeklyBossHistory(
  db: SQLiteDatabase,
  today: string = getLocalDateString()
): Promise<WeeklyBoss[]> {
  const rows = await db.getAllAsync<WeeklyBossRow>(
    `SELECT id, week_start, title, description, icon, target, xp, gold, status,
            start_date, end_date, stat_rewards, requires_approval, proof_uri,
            submitted_at, rejection_reason, rewards_claimed, completed_at, boss_config_id
     FROM weekly_boss
     ORDER BY week_start DESC, id DESC`
  );
  const bosses: WeeklyBoss[] = [];
  for (const row of rows) {
    const progress = (await loadBossProgress(db, row.id)).map(mapProgress);
    bosses.push(mapBoss(row, progress, today));
  }
  return bosses;
}

export async function completeBossObjective(
  db: SQLiteDatabase,
  progressId: number,
  input: { resultValue?: number; proofSubmission?: string } = {},
  today: string = getLocalDateString()
): Promise<
  | {
      ok: true;
      kind: 'objective_completed' | 'awaiting_approval' | 'boss_completed';
      bossId: number;
      progressId: number;
      rewards?: QuestRewardsAwarded;
    }
  | BossEngineError
> {
  let outcome:
    | {
        ok: true;
        kind: 'objective_completed' | 'awaiting_approval' | 'boss_completed';
        bossId: number;
        progressId: number;
        rewards?: QuestRewardsAwarded;
      }
    | BossEngineError = err('objective_not_found', 'Objective not found');

  try {
    await withDbTransaction(db, async (txn) => {
      const freeze = await assertNotFrozenForPlay(txn, today);
      if (!freeze.ok) {
        outcome = err('frozen', freeze.message);
        return;
      }

      const row = await txn.getFirstAsync<ProgressRow>(
        `SELECT id, boss_id, objective_id, sort_order, title, description, objective_type,
                quest_template_id, benchmark_value, benchmark_unit, target_count, status,
                progress_value, proof_uri, submitted_at, completed_at, rejection_reason
         FROM boss_objective_progress WHERE id = ?`,
        progressId
      );
      if (!row) {
        outcome = err('objective_not_found', `Objective progress ${progressId} not found`);
        return;
      }
      if (row.status !== 'pending') {
        outcome = err('objective_not_pending', `Objective is ${row.status}`);
        return;
      }

      const boss = await loadBossRow(txn, row.boss_id);
      if (!boss) {
        outcome = err('boss_not_found', `Boss ${row.boss_id} not found`);
        return;
      }

      const startDate =
        boss.start_date && boss.start_date.length > 0 ? boss.start_date : boss.week_start;
      const endDate =
        boss.end_date && boss.end_date.length > 0
          ? boss.end_date
          : addLocalDays(boss.week_start, 6);

      if (!isLocalDateInRange(today, startDate, endDate)) {
        outcome = err('not_active', 'Boss is not active for today');
        return;
      }
      if (
        boss.status === 'expired' ||
        boss.status === 'awaiting_approval' ||
        boss.rewards_claimed === 1 ||
        isTerminalBossStatus(boss.status as WeeklyBossStatus)
      ) {
        outcome = err('not_active', 'Boss is no longer completable');
        return;
      }

      if (row.objective_type === 'quest_template') {
        outcome = err(
          'invalid_input',
          'Quest-template objectives track daily quest completions automatically'
        );
        return;
      }

      let progressValue = row.target_count;
      if (row.objective_type === 'benchmark') {
        const value = input.resultValue;
        if (value == null || typeof value !== 'number' || !Number.isFinite(value)) {
          outcome = err('invalid_input', 'Benchmark result value is required');
          return;
        }
        if (row.benchmark_value != null && value < row.benchmark_value) {
          outcome = err(
            'benchmark_not_met',
            `Need at least ${row.benchmark_value} ${row.benchmark_unit}`.trim()
          );
          return;
        }
        progressValue = value;
      }

      const proof = input.proofSubmission?.trim() ?? null;
      const claim: SQLiteRunResult = await txn.runAsync(
        `UPDATE boss_objective_progress
         SET status = 'completed',
             progress_value = ?,
             proof_uri = COALESCE(?, proof_uri),
             completed_at = ?,
             rejection_reason = NULL
         WHERE id = ? AND status = 'pending'`,
        progressValue,
        proof,
        new Date().toISOString(),
        progressId
      );
      if (claim.changes === 0) {
        outcome = err('objective_not_pending', 'Objective was no longer pending');
        return;
      }

      // Mark boss active once work begins.
      await txn.runAsync(
        `UPDATE weekly_boss SET status = 'active'
         WHERE id = ? AND status = 'pending'`,
        row.boss_id
      );

      const advanced = await maybeAdvanceBossAfterObjectives(txn, row.boss_id);
      if (!advanced.ok) {
        throw new BossEngineRollbackError(advanced);
      }

      if (advanced.kind === 'completed' && advanced.rewards) {
        outcome = {
          ok: true,
          kind: 'boss_completed',
          bossId: row.boss_id,
          progressId,
          rewards: advanced.rewards,
        };
        return;
      }

      outcome = {
        ok: true,
        kind: advanced.kind === 'awaiting_approval' ? 'awaiting_approval' : 'objective_completed',
        bossId: row.boss_id,
        progressId,
      };
    });
  } catch (error) {
    if (error instanceof BossEngineRollbackError) {
      return error.engineError;
    }
    throw error;
  }

  return outcome;
}

export async function approveBoss(
  db: SQLiteDatabase,
  bossId: number
): Promise<
  | { ok: true; kind: 'approved'; bossId: number; rewards: QuestRewardsAwarded }
  | BossEngineError
> {
  let outcome:
    | { ok: true; kind: 'approved'; bossId: number; rewards: QuestRewardsAwarded }
    | BossEngineError = err('boss_not_found', 'Boss not found');

  try {
    await withDbTransaction(db, async (txn) => {
      const boss = await loadBossRow(txn, bossId);
      if (!boss) {
        outcome = err('boss_not_found', `Boss ${bossId} not found`);
        return;
      }
      if (boss.status !== 'awaiting_approval') {
        outcome = err(
          'approval_not_allowed',
          `Boss is ${boss.status}, expected awaiting_approval`
        );
        return;
      }

      const claimed = await claimBossRewards(txn, bossId, 'approved');
      if (!claimed.ok) {
        if (claimed.code === 'already_claimed') {
          outcome = claimed;
          return;
        }
        throw new BossEngineRollbackError(claimed);
      }
      outcome = { ok: true, kind: 'approved', bossId, rewards: claimed.rewards };
    });
  } catch (error) {
    if (error instanceof BossEngineRollbackError) {
      return error.engineError;
    }
    throw error;
  }

  return outcome;
}

export async function rejectBoss(
  db: SQLiteDatabase,
  bossId: number,
  reason?: string
): Promise<{ ok: true; kind: 'rejected'; bossId: number } | BossEngineError> {
  const boss = await loadBossRow(db, bossId);
  if (!boss) return err('boss_not_found', `Boss ${bossId} not found`);
  if (boss.status !== 'awaiting_approval') {
    return err('rejection_not_allowed', `Boss is ${boss.status}, expected awaiting_approval`);
  }
  if (boss.rewards_claimed === 1) {
    return err('rejection_not_allowed', 'Boss rewards were already claimed');
  }

  const trimmed = reason?.trim() || null;
  const claim: SQLiteRunResult = await db.runAsync(
    `UPDATE weekly_boss
     SET status = 'active', rejection_reason = ?, submitted_at = NULL
     WHERE id = ? AND status = 'awaiting_approval' AND rewards_claimed = 0`,
    trimmed,
    bossId
  );
  if (claim.changes === 0) {
    return err('rejection_not_allowed', 'Boss was no longer awaiting approval');
  }
  return { ok: true, kind: 'rejected', bossId };
}

export async function getPendingBossApprovals(
  db: SQLiteDatabase
): Promise<
  {
    id: number;
    title: string;
    weekStart: string;
    xp: number;
    gold: number;
    submittedAt: string | null;
  }[]
> {
  const rows = await db.getAllAsync<{
    id: number;
    title: string;
    week_start: string;
    xp: number;
    gold: number;
    submitted_at: string | null;
  }>(
    `SELECT id, title, week_start, xp, gold, submitted_at
     FROM weekly_boss
     WHERE status = 'awaiting_approval'
     ORDER BY submitted_at ASC, id ASC`
  );
  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    weekStart: row.week_start,
    xp: row.xp,
    gold: row.gold,
    submittedAt: row.submitted_at,
  }));
}
