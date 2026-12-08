import type { SQLiteDatabase } from 'expo-sqlite';

import { xpRequiredForLevel } from '@/constants/game';
import { ensureTodayQuests } from '@/db/ensure-today-quests';
import {
  applyShieldToFailedDate,
  ensureDailyRollover,
  getRestDaySetting,
  setRestDaySetting,
} from '@/game/daily-rollover-engine';
import { getRankProgressSnapshot } from '@/game/rank-engine';
import type {
  DailyQuest,
  Hunter,
  PersonalBest,
  ProgressSnapshot,
  ProofType,
  QuestCategory,
  QuestLogEntry,
  QuestStatus,
  QuestTemplate,
  Rank,
  Reward,
  RewardRequest,
  RewardRequestStatus,
  Stats,
  StatusSnapshot,
  WeeklyBoss,
} from '@/types/hunter';
import { getLocalDateString } from '@/utils/local-date';

type HunterRow = {
  id: number;
  name: string;
  level: number;
  xp: number;
  gold: number;
  rank: Rank;
  title: string;
  streak: number;
  longest_streak: number;
  shields: number;
};

type StatsRow = {
  hunter_id: number;
  str: number;
  agi: number;
  vit: number;
  intel: number;
  discipline: number;
};

function mapHunter(row: HunterRow): Hunter {
  return {
    id: row.id,
    name: row.name,
    level: row.level,
    xp: row.xp,
    gold: row.gold,
    rank: row.rank,
    title: row.title,
    streak: row.streak,
    longestStreak: row.longest_streak,
    shields: row.shields,
  };
}

function mapStats(row: StatsRow): Stats {
  return {
    hunterId: row.hunter_id,
    str: row.str,
    agi: row.agi,
    vit: row.vit,
    int: row.intel,
    discipline: row.discipline,
  };
}

type DailyQuestRow = {
  id: number;
  template_id: number;
  date: string;
  status: QuestStatus;
  title: string;
  description: string;
  category: QuestCategory;
  xp: number;
  gold: number;
  target_value: number;
  unit: string;
  timer_seconds: number | null;
  proof_type: ProofType;
  rejection_reason: string | null;
};

function mapDailyQuest(row: DailyQuestRow): DailyQuest {
  return {
    id: row.id,
    templateId: row.template_id,
    date: row.date,
    status: row.status,
    title: row.title,
    description: row.description,
    category: row.category,
    xp: row.xp,
    gold: row.gold,
    targetValue: row.target_value,
    unit: row.unit,
    timerSeconds: row.timer_seconds,
    proofType: row.proof_type,
    rejectionReason: row.rejection_reason,
  };
}

export async function getStatusSnapshot(db: SQLiteDatabase): Promise<StatusSnapshot | null> {
  const hunterRow = await db.getFirstAsync<HunterRow>('SELECT * FROM hunter WHERE id = 1');
  const statsRow = await db.getFirstAsync<StatsRow>('SELECT * FROM stats WHERE hunter_id = 1');

  if (!hunterRow || !statsRow) {
    return null;
  }

  await ensureDailyRollover(db);
  await ensureTodayQuests(db);

  const date = getLocalDateString();
  const counts = await db.getFirstAsync<{ total: number; completed: number }>(
    `SELECT
       COUNT(*) AS total,
       SUM(CASE WHEN status IN ('completed', 'approved') THEN 1 ELSE 0 END) AS completed
     FROM quest_instance
     WHERE date = ?`,
    date
  );

  // Re-read hunter after rollover may have refreshed streak fields.
  const hunterFresh =
    (await db.getFirstAsync<HunterRow>('SELECT * FROM hunter WHERE id = 1')) ?? hunterRow;
  const hunter = mapHunter(hunterFresh);

  const rankProgress = await getRankProgressSnapshot(db);
  const rankProgressView =
    'ok' in rankProgress
      ? {
          nextRank: null,
          nextMinLevel: null,
          trialUiStatus: 'locked' as const,
          instructions: null,
          trialType: null,
          benchmarkValue: null,
          benchmarkUnit: null,
          rejectionReason: null,
          activeTrialId: null,
        }
      : {
          nextRank: rankProgress.nextRank,
          nextMinLevel: rankProgress.nextRequirement?.minLevel ?? null,
          trialUiStatus: rankProgress.trialUiStatus,
          instructions: rankProgress.nextRequirement?.instructions ?? null,
          trialType: rankProgress.nextRequirement?.trialType ?? null,
          benchmarkValue: rankProgress.nextRequirement?.benchmarkValue ?? null,
          benchmarkUnit: rankProgress.nextRequirement?.benchmarkUnit ?? null,
          rejectionReason: rankProgress.lastRejectedTrial?.rejectionReason ?? null,
          activeTrialId: rankProgress.activeTrial?.id ?? null,
        };

  return {
    hunter,
    stats: mapStats(statsRow),
    todayCompleted: counts?.completed ?? 0,
    todayTotal: counts?.total ?? 0,
    xpToNextLevel: xpRequiredForLevel(hunter.level),
    rankProgress: rankProgressView,
  };
}

export async function getTodayQuests(db: SQLiteDatabase): Promise<DailyQuest[]> {
  await ensureDailyRollover(db);
  await ensureTodayQuests(db);

  const date = getLocalDateString();
  const rows = await db.getAllAsync<DailyQuestRow>(
    `SELECT
       qi.id,
       qi.template_id,
       qi.date,
       qi.status,
       qt.title,
       qt.description,
       qt.category,
       qt.xp,
       qt.gold,
       qt.target_value,
       qt.unit,
       qt.timer_seconds,
       qt.proof_type,
       qi.rejection_reason
     FROM quest_instance qi
     INNER JOIN quest_template qt ON qt.id = qi.template_id
     WHERE qi.date = ?
     ORDER BY qi.id ASC`,
    date
  );

  return rows.map(mapDailyQuest);
}

export async function getPendingQuestApprovals(
  db: SQLiteDatabase
): Promise<
  {
    id: number;
    title: string;
    date: string;
    proofUri: string | null;
    proofType: ProofType;
    submittedAt: string | null;
    xp: number;
    gold: number;
    category: QuestCategory;
  }[]
> {
  const rows = await db.getAllAsync<{
    id: number;
    title: string;
    date: string;
    proof_uri: string | null;
    proof_type: ProofType;
    submitted_at: string | null;
    xp: number;
    gold: number;
    category: QuestCategory;
  }>(
    `SELECT
       qi.id,
       qt.title,
       qi.date,
       qi.proof_uri,
       qt.proof_type,
       qi.submitted_at,
       qt.xp,
       qt.gold,
       qt.category
     FROM quest_instance qi
     INNER JOIN quest_template qt ON qt.id = qi.template_id
     WHERE qi.status = 'awaiting_approval'
     ORDER BY qi.id ASC`
  );

  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    date: row.date,
    proofUri: row.proof_uri,
    proofType: row.proof_type,
    submittedAt: row.submitted_at,
    xp: row.xp,
    gold: row.gold,
    category: row.category,
  }));
}

type QuestLogRow = DailyQuestRow & {
  completed_at: string | null;
};

type WeeklyBossRow = {
  id: number;
  week_start: string;
  title: string;
  target: number;
  xp: number;
  gold: number;
  status: WeeklyBoss['status'];
};

function daysAgoIsoDate(days: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString().slice(0, 10);
}

function startOfWeekIsoDate(): string {
  const date = new Date();
  const day = date.getUTCDay();
  const diff = day === 0 ? 6 : day - 1;
  date.setUTCDate(date.getUTCDate() - diff);
  return date.toISOString().slice(0, 10);
}

/** UI demo seed — fills archive rows if the log is empty. */
export async function ensureQuestLogDemoData(db: SQLiteDatabase): Promise<void> {
  const history = await db.getFirstAsync<{ total: number }>(
    `SELECT COUNT(*) AS total FROM quest_instance
     WHERE status IN ('completed', 'missed', 'approved')`
  );

  if ((history?.total ?? 0) === 0) {
    const templates = await db.getAllAsync<{ id: number }>(
      'SELECT id FROM quest_template ORDER BY id ASC'
    );
    const yesterday = daysAgoIsoDate(1);
    const twoDaysAgo = daysAgoIsoDate(2);

    if (templates[0]) {
      await db.runAsync(
        `INSERT INTO quest_instance (template_id, date, status, proof_uri, completed_at)
         VALUES (?, ?, 'completed', NULL, ?)`,
        templates[0].id,
        yesterday,
        `${yesterday}T08:30:00.000Z`
      );
    }
    if (templates[1]) {
      await db.runAsync(
        `INSERT INTO quest_instance (template_id, date, status, proof_uri, completed_at)
         VALUES (?, ?, 'missed', NULL, NULL)`,
        templates[1].id,
        yesterday
      );
    }
    if (templates[2]) {
      await db.runAsync(
        `INSERT INTO quest_instance (template_id, date, status, proof_uri, completed_at)
         VALUES (?, ?, 'completed', NULL, ?)`,
        templates[2].id,
        twoDaysAgo,
        `${twoDaysAgo}T19:10:00.000Z`
      );
    }
  }

  const bosses = await db.getFirstAsync<{ total: number }>(
    `SELECT COUNT(*) AS total FROM weekly_boss`
  );

  if ((bosses?.total ?? 0) === 0) {
    await db.runAsync(
      `INSERT INTO weekly_boss (week_start, title, target, xp, gold, status)
       VALUES (?, ?, ?, ?, ?, 'pending')`,
      startOfWeekIsoDate(),
      "Beat yesterday's pushup record",
      15,
      80,
      25
    );
  }
}

export async function getQuestLogEntries(db: SQLiteDatabase): Promise<QuestLogEntry[]> {
  const rows = await db.getAllAsync<QuestLogRow>(
    `SELECT
       qi.id,
       qi.template_id,
       qi.date,
       qi.status,
       qi.completed_at,
       qt.title,
       qt.description,
       qt.category,
       qt.xp,
       qt.gold,
       qt.target_value,
       qt.unit,
       qt.timer_seconds,
       qt.proof_type,
       qi.rejection_reason
     FROM quest_instance qi
     INNER JOIN quest_template qt ON qt.id = qi.template_id
     ORDER BY qi.date DESC, qi.id DESC`
  );

  return rows.map((row) => ({
    ...mapDailyQuest(row),
    completedAt: row.completed_at,
  }));
}

export async function getWeeklyBosses(db: SQLiteDatabase): Promise<WeeklyBoss[]> {
  const rows = await db.getAllAsync<WeeklyBossRow>(
    `SELECT id, week_start, title, target, xp, gold, status
     FROM weekly_boss
     ORDER BY week_start DESC, id DESC`
  );

  return rows.map((row) => ({
    id: row.id,
    weekStart: row.week_start,
    title: row.title,
    target: row.target,
    xp: row.xp,
    gold: row.gold,
    status: row.status,
  }));
}

const PB_UNITS: Record<string, string> = {
  pushups: 'reps',
  plank_seconds: 'sec',
  run_1km_seconds: 'sec',
};

const PB_LABELS: Record<string, string> = {
  pushups: 'Max Pushups',
  plank_seconds: 'Plank Hold',
  run_1km_seconds: '1km Run',
};

export async function ensureProgressDemoData(db: SQLiteDatabase): Promise<void> {
  const pbCount = await db.getFirstAsync<{ total: number }>(
    `SELECT COUNT(*) AS total FROM personal_best`
  );

  if ((pbCount?.total ?? 0) === 0) {
    const today = getLocalDateString();
    await db.runAsync(
      `INSERT INTO personal_best (exercise, value, date) VALUES (?, ?, ?)`,
      'pushups',
      12,
      today
    );
    await db.runAsync(
      `INSERT INTO personal_best (exercise, value, date) VALUES (?, ?, ?)`,
      'plank_seconds',
      25,
      today
    );
    await db.runAsync(
      `INSERT INTO personal_best (exercise, value, date) VALUES (?, ?, ?)`,
      'run_1km_seconds',
      420,
      today
    );
  }

  await db.runAsync(
    `UPDATE settings SET admin_pin_hash = COALESCE(admin_pin_hash, ?) WHERE id = 1`,
    '1234'
  );

  const stats = await db.getFirstAsync<{ str: number }>(
    'SELECT str FROM stats WHERE hunter_id = 1'
  );
  if ((stats?.str ?? 1) <= 1) {
    await db.runAsync(
      `UPDATE stats
       SET str = 3, agi = 2, vit = 3, intel = 2, discipline = 2
       WHERE hunter_id = 1`
    );
    await db.runAsync(
      `UPDATE hunter
       SET streak = 2, longest_streak = 4, xp = 35
       WHERE id = 1`
    );
  }
}

export async function getProgressSnapshot(db: SQLiteDatabase): Promise<ProgressSnapshot | null> {
  const hunterRow = await db.getFirstAsync<HunterRow>('SELECT * FROM hunter WHERE id = 1');
  const statsRow = await db.getFirstAsync<StatsRow>('SELECT * FROM stats WHERE hunter_id = 1');
  if (!hunterRow || !statsRow) {
    return null;
  }

  const hunter = mapHunter(hunterRow);
  const stats = mapStats(statsRow);

  const pbRows = await db.getAllAsync<{ exercise: string; value: number; date: string }>(
    `SELECT exercise, value, date FROM personal_best ORDER BY exercise ASC`
  );

  const personalBests: PersonalBest[] = pbRows.map((row) => ({
    exercise: PB_LABELS[row.exercise] ?? row.exercise,
    value: row.value,
    date: row.date,
    unit: PB_UNITS[row.exercise] ?? '',
  }));

  const weekStart = startOfWeekIsoDate();
  const weekStats = await db.getFirstAsync<{ total: number; completed: number }>(
    `SELECT
       COUNT(*) AS total,
       SUM(CASE WHEN status IN ('completed', 'approved') THEN 1 ELSE 0 END) AS completed
     FROM quest_instance
     WHERE date >= ?`,
    weekStart
  );

  const total = weekStats?.total ?? 0;
  const completed = weekStats?.completed ?? 0;
  const weeklyCompletionRate = total > 0 ? Math.round((completed / total) * 100) : 0;

  const xpRow = await db.getFirstAsync<{ total: number }>(
    `SELECT COALESCE(SUM(qt.xp), 0) AS total
     FROM quest_instance qi
     INNER JOIN quest_template qt ON qt.id = qi.template_id
     WHERE qi.status IN ('completed', 'approved')`
  );

  // UI chart series — synthetic growth toward current stats for frontend preview
  const statHistory = [
    {
      label: 'D-6',
      str: Math.max(1, stats.str - 2),
      agi: Math.max(1, stats.agi - 1),
      vit: Math.max(1, stats.vit - 2),
      int: Math.max(1, stats.int - 1),
      discipline: Math.max(1, stats.discipline - 1),
    },
    {
      label: 'D-4',
      str: Math.max(1, stats.str - 1),
      agi: Math.max(1, stats.agi - 1),
      vit: Math.max(1, stats.vit - 1),
      int: stats.int,
      discipline: Math.max(1, stats.discipline - 1),
    },
    {
      label: 'D-2',
      str: stats.str,
      agi: stats.agi,
      vit: Math.max(1, stats.vit - 1),
      int: stats.int,
      discipline: stats.discipline,
    },
    {
      label: 'Now',
      str: stats.str,
      agi: stats.agi,
      vit: stats.vit,
      int: stats.int,
      discipline: stats.discipline,
    },
  ];

  return {
    hunter,
    stats,
    personalBests,
    weeklyCompletionRate,
    totalXpEarned: (xpRow?.total ?? 0) + hunter.xp,
    statHistory,
  };
}

export async function getActiveRewards(db: SQLiteDatabase): Promise<Reward[]> {
  const rows = await db.getAllAsync<{ id: number; title: string; gold_cost: number; active: number }>(
    `SELECT id, title, gold_cost, active FROM reward WHERE active = 1 ORDER BY gold_cost ASC`
  );

  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    goldCost: row.gold_cost,
    active: row.active === 1,
  }));
}

export async function getRewardRequests(db: SQLiteDatabase): Promise<RewardRequest[]> {
  const rows = await db.getAllAsync<{
    id: number;
    reward_id: number;
    reward_title: string;
    gold_cost: number;
    status: RewardRequestStatus;
    created_at: string;
    resolved_at: string | null;
  }>(
    `SELECT
       rr.id,
       rr.reward_id,
       rr.reward_title,
       rr.gold_cost,
       rr.status,
       rr.created_at,
       rr.resolved_at
     FROM reward_request rr
     ORDER BY rr.created_at DESC`
  );

  return rows.map((row) => ({
    id: row.id,
    rewardId: row.reward_id,
    rewardTitle: row.reward_title,
    goldCost: row.gold_cost,
    status: row.status,
    createdAt: row.created_at,
    resolvedAt: row.resolved_at,
  }));
}

export async function getHunterGold(db: SQLiteDatabase): Promise<number> {
  const row = await db.getFirstAsync<{ gold: number }>('SELECT gold FROM hunter WHERE id = 1');
  const gold = row == null ? Number.NaN : Number(row.gold);
  return Number.isFinite(gold) ? gold : 0;
}

export async function verifyAdminPin(db: SQLiteDatabase, pin: string): Promise<boolean> {
  const row = await db.getFirstAsync<{ admin_pin_hash: string | null }>(
    'SELECT admin_pin_hash FROM settings WHERE id = 1'
  );
  return (row?.admin_pin_hash ?? '1234') === pin;
}

export async function getQuestTemplates(db: SQLiteDatabase): Promise<QuestTemplate[]> {
  const rows = await db.getAllAsync<{
    id: number;
    title: string;
    description: string;
    category: QuestCategory;
    stat_rewards: string;
    xp: number;
    gold: number;
    target_value: number;
    unit: string;
    timer_seconds: number | null;
    proof_type: ProofType;
    daily_cap: number | null;
  }>(
    `SELECT id, title, description, category, stat_rewards, xp, gold, target_value, unit, timer_seconds, proof_type, daily_cap
     FROM quest_template
     ORDER BY id ASC`
  );

  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    description: row.description,
    category: row.category,
    statRewards: row.stat_rewards,
    xp: row.xp,
    gold: row.gold,
    targetValue: row.target_value,
    unit: row.unit,
    timerSeconds: row.timer_seconds,
    proofType: row.proof_type,
    dailyCap: row.daily_cap,
  }));
}

export async function getAllRewards(db: SQLiteDatabase): Promise<Reward[]> {
  const rows = await db.getAllAsync<{ id: number; title: string; gold_cost: number; active: number }>(
    `SELECT id, title, gold_cost, active FROM reward ORDER BY id ASC`
  );

  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    goldCost: row.gold_cost,
    active: row.active === 1,
  }));
}

export async function getAdminOverview(db: SQLiteDatabase): Promise<{
  pendingApprovals: number;
  activeRewards: number;
  questTemplates: number;
  weeklyCompletionRate: number;
  hunterGold: number;
}> {
  const rewardApprovals = await db.getFirstAsync<{ total: number }>(
    `SELECT COUNT(*) AS total FROM reward_request WHERE status = 'requested'`
  );
  const questApprovals = await db.getFirstAsync<{ total: number }>(
    `SELECT COUNT(*) AS total FROM quest_instance WHERE status = 'awaiting_approval'`
  );
  const rankApprovals = await db.getFirstAsync<{ total: number }>(
    `SELECT COUNT(*) AS total FROM rank_trial WHERE status = 'awaiting_approval'`
  );
  const rewards = await db.getFirstAsync<{ total: number }>(
    `SELECT COUNT(*) AS total FROM reward WHERE active = 1`
  );
  const templates = await db.getFirstAsync<{ total: number }>(
    `SELECT COUNT(*) AS total FROM quest_template WHERE active = 1`
  );
  const hunterGold = await getHunterGold(db);

  const weekStart = startOfWeekIsoDate();
  const weekStats = await db.getFirstAsync<{ total: number; completed: number }>(
    `SELECT
       COUNT(*) AS total,
       SUM(CASE WHEN status IN ('completed', 'approved') THEN 1 ELSE 0 END) AS completed
     FROM quest_instance
     WHERE date >= ?`,
    weekStart
  );
  const total = weekStats?.total ?? 0;
  const completed = weekStats?.completed ?? 0;

  return {
    pendingApprovals:
      (rewardApprovals?.total ?? 0) +
      (questApprovals?.total ?? 0) +
      (rankApprovals?.total ?? 0),
    activeRewards: rewards?.total ?? 0,
    questTemplates: templates?.total ?? 0,
    weeklyCompletionRate: total > 0 ? Math.round((completed / total) * 100) : 0,
    hunterGold,
  };
}

export async function getAdminRestDay(db: SQLiteDatabase): Promise<number> {
  return getRestDaySetting(db);
}

export async function updateAdminRestDay(db: SQLiteDatabase, isoWeekday: number): Promise<void> {
  await setRestDaySetting(db, isoWeekday);
}

export async function getHunterShields(db: SQLiteDatabase): Promise<number> {
  const row = await db.getFirstAsync<{ shields: number }>('SELECT shields FROM hunter WHERE id = 1');
  return row?.shields ?? 0;
}

export async function getFailedUnshieldedDates(db: SQLiteDatabase): Promise<string[]> {
  const rows = await db.getAllAsync<{ date: string }>(
    `SELECT date FROM daily_outcome
     WHERE outcome = 'failed' AND shield_applied = 0
     ORDER BY date DESC`
  );
  return rows.map((row) => row.date);
}

export async function adminApplyShieldToDate(db: SQLiteDatabase, date: string) {
  return applyShieldToFailedDate(db, date);
}
