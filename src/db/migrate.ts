import type { SQLiteDatabase } from 'expo-sqlite';

import {
  DEFAULT_HUNTER_NAME,
  DEFAULT_RANK,
  DEFAULT_TITLE,
} from '@/constants/game';
import { DEFAULT_RANK_REQUIREMENTS } from '@/constants/ranks';
import {
  planQuestInstanceDedupe,
  type QuestInstanceDedupeRow,
} from '@/db/quest-instance-dedupe';
import { DEFAULT_DAILY_CAPS, WORKLOAD_LIMITS } from '@/constants/safety';
import { addLocalDays } from '@/utils/local-date';

const DATABASE_VERSION = 13;

/** Fallback when a legacy reward_request has no matching reward row. */
export const MISSING_REWARD_TITLE_FALLBACK = '[Missing reward]';
export const MISSING_REWARD_GOLD_FALLBACK = 0;

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Idempotent stats column repair.
 * Early prototypes stored intelligence as `int` (SQL type name / reserved-ish);
 * current code expects `intel`. Existing installs keep the old column name and
 * then fail on UPDATE/SELECT of `intel`.
 */
export async function ensureStatsSchema(db: SQLiteDatabase): Promise<void> {
  const columns = await db.getAllAsync<{ name: string }>(`PRAGMA table_info(stats)`);
  if (columns.length === 0) {
    return;
  }

  const names = new Set(columns.map((column) => column.name));
  if (names.has('intel')) {
    return;
  }

  if (names.has('int')) {
    // Quote `int` — bare IDENTIFIER can be parsed as a type name on some builds.
    await db.execAsync(`ALTER TABLE stats RENAME COLUMN "int" TO intel`);
    return;
  }

  await db.execAsync(`ALTER TABLE stats ADD COLUMN intel INTEGER NOT NULL DEFAULT 1`);
}

export async function hasStatsSchema(db: SQLiteDatabase): Promise<boolean> {
  const columns = await db.getAllAsync<{ name: string }>(`PRAGMA table_info(stats)`);
  if (columns.length === 0) {
    return false;
  }
  return columns.some((column) => column.name === 'intel');
}

/** Idempotent Phase 2 schema repair (rollover cursor + daily outcomes). */
export async function ensurePhase2Schema(db: SQLiteDatabase): Promise<void> {
  const columns = await db.getAllAsync<{ name: string }>(`PRAGMA table_info(settings)`);
  // Fresh DB before v0 seed has no settings table yet — nothing to repair.
  if (columns.length === 0) {
    return;
  }

  const hasLastRolloverDate = columns.some((column) => column.name === 'last_rollover_date');

  if (!hasLastRolloverDate) {
    // Keep DDL outside nested transactions — web/wa-sqlite can fail to persist
    // ALTER TABLE when nested inside withTransactionAsync.
    await db.execAsync(`ALTER TABLE settings ADD COLUMN last_rollover_date TEXT`);
  }

  await db.execAsync(`
CREATE TABLE IF NOT EXISTS daily_outcome (
  date TEXT PRIMARY KEY NOT NULL,
  outcome TEXT NOT NULL,
  shield_applied INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);
`);
}

export async function hasPhase2Schema(db: SQLiteDatabase): Promise<boolean> {
  const columns = await db.getAllAsync<{ name: string }>(`PRAGMA table_info(settings)`);
  if (columns.length === 0) {
    return false;
  }
  return columns.some((column) => column.name === 'last_rollover_date');
}

/**
 * Idempotent Phase 3 schema repair for reward_request snapshots.
 * Adds gold_cost / reward_title / resolved_at when missing, then backfills.
 *
 * Orphaned requests (reward row deleted): gold_cost → 0, title → '[Missing reward]'.
 * Statuses and request rows are never deleted or rewritten beyond snapshot fill.
 */
export async function ensurePhase3Schema(db: SQLiteDatabase): Promise<void> {
  const columns = await db.getAllAsync<{ name: string }>(`PRAGMA table_info(reward_request)`);
  // Fresh DB before v0 seed has no reward_request yet — nothing to repair.
  if (columns.length === 0) {
    return;
  }

  const names = new Set(columns.map((column) => column.name));

  // Keep DDL outside nested transactions — web/wa-sqlite can fail to persist
  // ALTER TABLE when nested inside withTransactionAsync.
  if (!names.has('gold_cost')) {
    await db.execAsync(`ALTER TABLE reward_request ADD COLUMN gold_cost INTEGER`);
  }
  if (!names.has('reward_title')) {
    await db.execAsync(`ALTER TABLE reward_request ADD COLUMN reward_title TEXT`);
  }
  if (!names.has('resolved_at')) {
    await db.execAsync(`ALTER TABLE reward_request ADD COLUMN resolved_at TEXT`);
  }

  // Backfill snapshots from the live reward catalogue where still null.
  await db.execAsync(`
UPDATE reward_request
SET
  gold_cost = (
    SELECT r.gold_cost FROM reward r WHERE r.id = reward_request.reward_id
  ),
  reward_title = (
    SELECT r.title FROM reward r WHERE r.id = reward_request.reward_id
  )
WHERE gold_cost IS NULL OR reward_title IS NULL;
`);

  // Legacy orphans: reward row gone — safe fixed fallbacks (documented constants).
  await db.runAsync(
    `UPDATE reward_request
     SET gold_cost = ?
     WHERE gold_cost IS NULL`,
    MISSING_REWARD_GOLD_FALLBACK
  );
  await db.runAsync(
    `UPDATE reward_request
     SET reward_title = ?
     WHERE reward_title IS NULL OR TRIM(reward_title) = ''`,
    MISSING_REWARD_TITLE_FALLBACK
  );
}

export async function hasPhase3Schema(db: SQLiteDatabase): Promise<boolean> {
  const columns = await db.getAllAsync<{ name: string }>(`PRAGMA table_info(reward_request)`);
  if (columns.length === 0) {
    return false;
  }
  const names = new Set(columns.map((column) => column.name));
  return names.has('gold_cost') && names.has('reward_title') && names.has('resolved_at');
}

/**
 * Idempotent Phase 4 schema repair for proof submission metadata.
 * Adds submitted_at / rejection_reason when missing. Preserves proof_uri data.
 */
export async function ensurePhase4Schema(db: SQLiteDatabase): Promise<void> {
  const columns = await db.getAllAsync<{ name: string }>(`PRAGMA table_info(quest_instance)`);
  // Fresh DB before v0 seed has no quest_instance yet — nothing to repair.
  if (columns.length === 0) {
    return;
  }

  const names = new Set(columns.map((column) => column.name));

  // Keep DDL outside nested transactions — web/wa-sqlite can fail to persist
  // ALTER TABLE when nested inside withTransactionAsync.
  if (!names.has('submitted_at')) {
    await db.execAsync(`ALTER TABLE quest_instance ADD COLUMN submitted_at TEXT`);
  }
  if (!names.has('rejection_reason')) {
    await db.execAsync(`ALTER TABLE quest_instance ADD COLUMN rejection_reason TEXT`);
  }
}

export async function hasPhase4Schema(db: SQLiteDatabase): Promise<boolean> {
  const columns = await db.getAllAsync<{ name: string }>(`PRAGMA table_info(quest_instance)`);
  if (columns.length === 0) {
    return false;
  }
  const names = new Set(columns.map((column) => column.name));
  return names.has('submitted_at') && names.has('rejection_reason');
}

/**
 * Idempotent Phase 5 schema: rank requirements, trials, and advancement history.
 * Does not rewrite hunter.rank / level / xp / stats.
 *
 * Trial rows snapshot requirement fields at submit time so later Admin edits
 * cannot silently change what a pending trial was attempting.
 */
export async function ensurePhase5Schema(db: SQLiteDatabase): Promise<void> {
  await db.execAsync(`
CREATE TABLE IF NOT EXISTS rank_requirement (
  to_rank TEXT PRIMARY KEY NOT NULL,
  min_level INTEGER NOT NULL,
  trial_type TEXT NOT NULL,
  benchmark_value REAL,
  benchmark_unit TEXT NOT NULL DEFAULT '',
  instructions TEXT NOT NULL,
  quest_template_id INTEGER,
  sort_order INTEGER NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  FOREIGN KEY (quest_template_id) REFERENCES quest_template(id)
);

CREATE TABLE IF NOT EXISTS rank_trial (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  from_rank TEXT NOT NULL,
  to_rank TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'awaiting_approval',
  note TEXT,
  result_value REAL,
  submitted_at TEXT NOT NULL,
  resolved_at TEXT,
  rejection_reason TEXT,
  requirement_trial_type TEXT,
  requirement_min_level INTEGER,
  requirement_benchmark_value REAL,
  requirement_benchmark_unit TEXT,
  requirement_instructions TEXT,
  requirement_quest_template_id INTEGER
);

CREATE TABLE IF NOT EXISTS rank_advancement (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  from_rank TEXT NOT NULL,
  to_rank TEXT NOT NULL,
  trial_id INTEGER,
  advanced_at TEXT NOT NULL,
  FOREIGN KEY (trial_id) REFERENCES rank_trial(id)
);
`);

  // Additive repair for DBs that created rank_trial before snapshot columns landed.
  const columns = await db.getAllAsync<{ name: string }>(`PRAGMA table_info(rank_trial)`);
  if (columns.length === 0) {
    return;
  }
  const names = new Set(columns.map((column) => column.name));
  if (!names.has('requirement_trial_type')) {
    await db.execAsync(`ALTER TABLE rank_trial ADD COLUMN requirement_trial_type TEXT`);
  }
  if (!names.has('requirement_min_level')) {
    await db.execAsync(`ALTER TABLE rank_trial ADD COLUMN requirement_min_level INTEGER`);
  }
  if (!names.has('requirement_benchmark_value')) {
    await db.execAsync(`ALTER TABLE rank_trial ADD COLUMN requirement_benchmark_value REAL`);
  }
  if (!names.has('requirement_benchmark_unit')) {
    await db.execAsync(`ALTER TABLE rank_trial ADD COLUMN requirement_benchmark_unit TEXT`);
  }
  if (!names.has('requirement_instructions')) {
    await db.execAsync(`ALTER TABLE rank_trial ADD COLUMN requirement_instructions TEXT`);
  }
  if (!names.has('requirement_quest_template_id')) {
    await db.execAsync(
      `ALTER TABLE rank_trial ADD COLUMN requirement_quest_template_id INTEGER`
    );
  }
}

export async function hasPhase5Schema(db: SQLiteDatabase): Promise<boolean> {
  const req = await db.getFirstAsync<{ name: string }>(
    `SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'rank_requirement'`
  );
  const trial = await db.getFirstAsync<{ name: string }>(
    `SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'rank_trial'`
  );
  const adv = await db.getFirstAsync<{ name: string }>(
    `SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'rank_advancement'`
  );
  return Boolean(req && trial && adv);
}

/**
 * Idempotent Phase 6 schema: weekly boss config/objectives/progress + special quests.
 * Extends existing weekly_boss rows; never deletes historical boss data.
 */
export async function ensurePhase6Schema(db: SQLiteDatabase): Promise<void> {
  await db.execAsync(`
CREATE TABLE IF NOT EXISTS boss_config (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  week_start TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  icon TEXT,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  xp INTEGER NOT NULL,
  gold INTEGER NOT NULL,
  stat_rewards TEXT NOT NULL DEFAULT '{}',
  requires_approval INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS boss_objective (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  boss_config_id INTEGER NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  objective_type TEXT NOT NULL,
  quest_template_id INTEGER,
  benchmark_value REAL,
  benchmark_unit TEXT NOT NULL DEFAULT '',
  target_count INTEGER NOT NULL DEFAULT 1,
  FOREIGN KEY (boss_config_id) REFERENCES boss_config(id),
  FOREIGN KEY (quest_template_id) REFERENCES quest_template(id)
);

CREATE TABLE IF NOT EXISTS boss_objective_progress (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  boss_id INTEGER NOT NULL,
  objective_id INTEGER,
  sort_order INTEGER NOT NULL DEFAULT 0,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  objective_type TEXT NOT NULL,
  quest_template_id INTEGER,
  benchmark_value REAL,
  benchmark_unit TEXT NOT NULL DEFAULT '',
  target_count INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'pending',
  progress_value REAL NOT NULL DEFAULT 0,
  proof_uri TEXT,
  submitted_at TEXT,
  completed_at TEXT,
  rejection_reason TEXT,
  FOREIGN KEY (boss_id) REFERENCES weekly_boss(id)
);

CREATE TABLE IF NOT EXISTS special_quest (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  start_date TEXT,
  end_date TEXT,
  xp INTEGER NOT NULL,
  gold INTEGER NOT NULL,
  stat_rewards TEXT NOT NULL DEFAULT '{}',
  proof_type TEXT NOT NULL DEFAULT 'none',
  requires_approval INTEGER NOT NULL DEFAULT 0,
  max_completions INTEGER NOT NULL DEFAULT 1,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS special_quest_attempt (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  special_quest_id INTEGER NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  xp INTEGER NOT NULL,
  gold INTEGER NOT NULL,
  stat_rewards TEXT NOT NULL DEFAULT '{}',
  proof_type TEXT NOT NULL DEFAULT 'none',
  requires_approval INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending',
  proof_uri TEXT,
  submitted_at TEXT,
  completed_at TEXT,
  rejection_reason TEXT,
  rewards_claimed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  FOREIGN KEY (special_quest_id) REFERENCES special_quest(id)
);
`);

  await db.execAsync(`
CREATE UNIQUE INDEX IF NOT EXISTS idx_boss_config_week_start
  ON boss_config(week_start);
`);

  // Additive columns on legacy weekly_boss (keep DDL outside nested transactions).
  const bossColumns = await db.getAllAsync<{ name: string }>(`PRAGMA table_info(weekly_boss)`);
  if (bossColumns.length > 0) {
    const names = new Set(bossColumns.map((column) => column.name));
    const addColumn = async (name: string, ddl: string) => {
      if (!names.has(name)) {
        await db.execAsync(`ALTER TABLE weekly_boss ADD COLUMN ${ddl}`);
        names.add(name);
      }
    };

    await addColumn('description', `description TEXT NOT NULL DEFAULT ''`);
    await addColumn('icon', `icon TEXT`);
    await addColumn('start_date', `start_date TEXT`);
    await addColumn('end_date', `end_date TEXT`);
    await addColumn('stat_rewards', `stat_rewards TEXT NOT NULL DEFAULT '{}'`);
    await addColumn('requires_approval', `requires_approval INTEGER NOT NULL DEFAULT 0`);
    await addColumn('proof_uri', `proof_uri TEXT`);
    await addColumn('submitted_at', `submitted_at TEXT`);
    await addColumn('rejection_reason', `rejection_reason TEXT`);
    await addColumn('rewards_claimed', `rewards_claimed INTEGER NOT NULL DEFAULT 0`);
    await addColumn('completed_at', `completed_at TEXT`);
    await addColumn('boss_config_id', `boss_config_id INTEGER`);

    // Backfill local week window for legacy rows that only had week_start.
    const legacy = await db.getAllAsync<{ id: number; week_start: string; start_date: string | null; end_date: string | null }>(
      `SELECT id, week_start, start_date, end_date FROM weekly_boss`
    );
    for (const row of legacy) {
      const start = row.start_date && row.start_date.length > 0 ? row.start_date : row.week_start;
      const end =
        row.end_date && row.end_date.length > 0 ? row.end_date : addLocalDays(row.week_start, 6);
      if (row.start_date !== start || row.end_date !== end) {
        await db.runAsync(
          `UPDATE weekly_boss SET start_date = ?, end_date = ? WHERE id = ?`,
          start,
          end,
          row.id
        );
      }
    }

    // Deduplicate week_start before unique index.
    // Prefer the rewarded/completed row so earned rewards and history are not dropped.
    const weekGroups = await db.getAllAsync<{ week_start: string; cnt: number }>(
      `SELECT week_start, COUNT(*) AS cnt FROM weekly_boss GROUP BY week_start HAVING COUNT(*) > 1`
    );
    for (const group of weekGroups) {
      const rows = await db.getAllAsync<{
        id: number;
        status: string;
        rewards_claimed: number | null;
      }>(
        `SELECT id, status, rewards_claimed FROM weekly_boss WHERE week_start = ? ORDER BY id DESC`,
        group.week_start
      );
      const keep =
        rows.find((row) => (row.rewards_claimed ?? 0) === 1) ??
        rows.find((row) =>
          row.status === 'completed' ||
          row.status === 'approved' ||
          row.status === 'defeated' ||
          row.status === 'awaiting_approval'
        ) ??
        rows[0];
      if (!keep) {
        continue;
      }
      for (const dup of rows) {
        if (dup.id === keep.id) {
          continue;
        }
        await db.runAsync(`DELETE FROM boss_objective_progress WHERE boss_id = ?`, dup.id);
        await db.runAsync(`DELETE FROM weekly_boss WHERE id = ?`, dup.id);
      }
    }

    await db.execAsync(`
CREATE UNIQUE INDEX IF NOT EXISTS idx_weekly_boss_week_start
  ON weekly_boss(week_start);
`);
  }
}

export async function hasPhase6Schema(db: SQLiteDatabase): Promise<boolean> {
  const config = await db.getFirstAsync<{ name: string }>(
    `SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'boss_config'`
  );
  const special = await db.getFirstAsync<{ name: string }>(
    `SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'special_quest'`
  );
  const progress = await db.getFirstAsync<{ name: string }>(
    `SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'boss_objective_progress'`
  );
  return Boolean(config && special && progress);
}

function isValidStoredDailyCaps(raw: string): boolean {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed == null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return false;
    }
    const obj = parsed as Record<string, unknown>;
    const physical = obj.maxPhysicalQuestsPerDay;
    const minutes = obj.maxExerciseMinutesPerDay;
    return (
      typeof physical === 'number' &&
      Number.isInteger(physical) &&
      physical >= WORKLOAD_LIMITS.maxPhysicalQuestsPerDay.min &&
      physical <= WORKLOAD_LIMITS.maxPhysicalQuestsPerDay.max &&
      typeof minutes === 'number' &&
      Number.isInteger(minutes) &&
      minutes >= WORKLOAD_LIMITS.maxExerciseMinutesPerDay.min &&
      minutes <= WORKLOAD_LIMITS.maxExerciseMinutesPerDay.max
    );
  } catch {
    return false;
  }
}

/**
 * Phase 7: normalize parent workload caps in settings.daily_caps.
 * Additive / idempotent — never rewrites hunter progress, proofs, or history.
 * Valid parent caps are left untouched; empty/malformed values become defaults.
 */
export async function ensurePhase7Schema(db: SQLiteDatabase): Promise<void> {
  const columns = await db.getAllAsync<{ name: string }>(`PRAGMA table_info(settings)`);
  if (columns.length === 0) {
    return;
  }
  const names = new Set(columns.map((column) => column.name));
  if (!names.has('daily_caps')) {
    await db.execAsync(
      `ALTER TABLE settings ADD COLUMN daily_caps TEXT NOT NULL DEFAULT '{}'`
    );
  }

  const row = await db.getFirstAsync<{ daily_caps: string | null }>(
    `SELECT daily_caps FROM settings WHERE id = 1`
  );
  if (!row) {
    return;
  }

  const raw = row.daily_caps?.trim() ?? '';
  if (!isValidStoredDailyCaps(raw)) {
    await db.runAsync(
      `UPDATE settings SET daily_caps = ? WHERE id = 1`,
      JSON.stringify(DEFAULT_DAILY_CAPS)
    );
  }
}

export async function hasPhase7Schema(db: SQLiteDatabase): Promise<boolean> {
  const columns = await db.getAllAsync<{ name: string }>(`PRAGMA table_info(settings)`);
  if (columns.length === 0) {
    return false;
  }
  if (!columns.some((column) => column.name === 'daily_caps')) {
    return false;
  }
  const row = await db.getFirstAsync<{ daily_caps: string | null }>(
    `SELECT daily_caps FROM settings WHERE id = 1`
  );
  if (!row?.daily_caps) {
    return false;
  }
  try {
    const parsed: unknown = JSON.parse(row.daily_caps);
    return (
      parsed != null &&
      typeof parsed === 'object' &&
      !Array.isArray(parsed) &&
      'maxPhysicalQuestsPerDay' in parsed
    );
  } catch {
    return false;
  }
}

/** Seed default rank ladder rows once (idempotent by to_rank). */
export async function ensureRankRequirementSeeds(db: SQLiteDatabase): Promise<void> {
  // Table may not exist yet on a brand-new DB before Phase 5 DDL.
  if (!(await hasPhase5Schema(db))) {
    return;
  }

  for (const seed of DEFAULT_RANK_REQUIREMENTS) {
    const existing = await db.getFirstAsync<{ to_rank: string }>(
      `SELECT to_rank FROM rank_requirement WHERE to_rank = ? LIMIT 1`,
      seed.toRank
    );
    if (existing) {
      continue;
    }
    await db.runAsync(
      `INSERT INTO rank_requirement
        (to_rank, min_level, trial_type, benchmark_value, benchmark_unit, instructions, quest_template_id, sort_order, active)
       VALUES (?, ?, ?, ?, ?, ?, NULL, ?, 1)`,
      seed.toRank,
      seed.minLevel,
      seed.trialType,
      seed.benchmarkValue,
      seed.benchmarkUnit,
      seed.instructions,
      seed.sortOrder
    );
  }
}

/** Seed proof-required demo templates once (idempotent by title). */
async function ensureProofQuestTemplates(db: SQLiteDatabase): Promise<void> {
  const proofTemplates: {
    title: string;
    description: string;
    category: string;
    statRewards: string;
    xp: number;
    gold: number;
    targetValue: number;
    unit: string;
    proofType: 'photo' | 'video' | 'note';
  }[] = [
    {
      title: 'Make Your Bed',
      description: 'Straighten sheets and pillows, then submit a photo as proof.',
      category: 'discipline',
      statRewards: JSON.stringify({ discipline: 1 }),
      xp: 15,
      gold: 4,
      targetValue: 1,
      unit: 'times',
      proofType: 'photo',
    },
    {
      title: 'Practice Form Check',
      description: 'Film a short clip of your exercise form for parent review.',
      category: 'physical',
      statRewards: JSON.stringify({ str: 1 }),
      xp: 20,
      gold: 5,
      targetValue: 1,
      unit: 'clips',
      proofType: 'video',
    },
    {
      title: 'Reflect on Today',
      description: 'Write a short note about one thing you finished well.',
      category: 'intelligence',
      statRewards: JSON.stringify({ int: 1 }),
      xp: 12,
      gold: 3,
      targetValue: 1,
      unit: 'notes',
      proofType: 'note',
    },
  ];

  for (const quest of proofTemplates) {
    const existing = await db.getFirstAsync<{ id: number }>(
      `SELECT id FROM quest_template WHERE title = ? LIMIT 1`,
      quest.title
    );
    if (existing) {
      continue;
    }
    await db.runAsync(
      `INSERT INTO quest_template
        (title, description, category, stat_rewards, xp, gold, target_value, unit, timer_seconds, proof_type, daily_cap, active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, NULL, 1)`,
      quest.title,
      quest.description,
      quest.category,
      quest.statRewards,
      quest.xp,
      quest.gold,
      quest.targetValue,
      quest.unit,
      quest.proofType
    );
  }
}

function daysAgoIsoDate(days: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString().slice(0, 10);
}

function startOfWeekIsoDate(): string {
  const date = new Date();
  const day = date.getUTCDay(); // 0 Sun
  const diff = day === 0 ? 6 : day - 1; // Monday start
  date.setUTCDate(date.getUTCDate() - diff);
  return date.toISOString().slice(0, 10);
}

export async function migrateDb(db: SQLiteDatabase): Promise<void> {
  const result = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  let currentDbVersion = result?.user_version ?? 0;

  if (currentDbVersion < DATABASE_VERSION) {
  if (currentDbVersion === 0) {
    await db.execAsync(`
PRAGMA journal_mode = 'wal';
PRAGMA foreign_keys = ON;

CREATE TABLE hunter (
  id INTEGER PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  level INTEGER NOT NULL DEFAULT 1,
  xp INTEGER NOT NULL DEFAULT 0,
  gold INTEGER NOT NULL DEFAULT 0,
  rank TEXT NOT NULL DEFAULT 'E',
  title TEXT NOT NULL,
  streak INTEGER NOT NULL DEFAULT 0,
  longest_streak INTEGER NOT NULL DEFAULT 0,
  shields INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE stats (
  hunter_id INTEGER PRIMARY KEY NOT NULL,
  str INTEGER NOT NULL DEFAULT 1,
  agi INTEGER NOT NULL DEFAULT 1,
  vit INTEGER NOT NULL DEFAULT 1,
  intel INTEGER NOT NULL DEFAULT 1,
  discipline INTEGER NOT NULL DEFAULT 1,
  FOREIGN KEY (hunter_id) REFERENCES hunter(id)
);

CREATE TABLE quest_template (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  category TEXT NOT NULL,
  stat_rewards TEXT NOT NULL,
  xp INTEGER NOT NULL,
  gold INTEGER NOT NULL,
  target_value REAL NOT NULL,
  unit TEXT NOT NULL,
  timer_seconds INTEGER,
  proof_type TEXT NOT NULL DEFAULT 'none',
  daily_cap REAL,
  active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE quest_instance (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  template_id INTEGER NOT NULL,
  date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  proof_uri TEXT,
  completed_at TEXT,
  submitted_at TEXT,
  rejection_reason TEXT,
  FOREIGN KEY (template_id) REFERENCES quest_template(id)
);

CREATE TABLE weekly_boss (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  week_start TEXT NOT NULL,
  title TEXT NOT NULL,
  target REAL NOT NULL,
  xp INTEGER NOT NULL,
  gold INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
);

CREATE TABLE reward (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  title TEXT NOT NULL,
  gold_cost INTEGER NOT NULL,
  active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE reward_request (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  reward_id INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'requested',
  created_at TEXT NOT NULL,
  gold_cost INTEGER NOT NULL,
  reward_title TEXT NOT NULL,
  resolved_at TEXT,
  FOREIGN KEY (reward_id) REFERENCES reward(id)
);

CREATE TABLE personal_best (
  exercise TEXT PRIMARY KEY NOT NULL,
  value REAL NOT NULL,
  date TEXT NOT NULL
);

CREATE TABLE settings (
  id INTEGER PRIMARY KEY NOT NULL,
  admin_pin_hash TEXT,
  rest_day INTEGER NOT NULL DEFAULT 0,
  notification_time TEXT NOT NULL DEFAULT '07:00',
  daily_caps TEXT NOT NULL DEFAULT '{}'
);
`);

    await db.runAsync(
      `INSERT INTO hunter (id, name, level, xp, gold, rank, title, streak, longest_streak, shields)
       VALUES (1, ?, 1, 0, 50, ?, ?, 0, 0, 0)`,
      DEFAULT_HUNTER_NAME,
      DEFAULT_RANK,
      DEFAULT_TITLE
    );

    await db.runAsync(
      `INSERT INTO stats (hunter_id, str, agi, vit, intel, discipline)
       VALUES (1, 1, 1, 1, 1, 1)`
    );

    await db.runAsync(
      `INSERT INTO settings (id, admin_pin_hash, rest_day, notification_time, daily_caps)
       VALUES (1, NULL, 0, '07:00', '{}')`
    );

    const starterQuests: {
      title: string;
      description: string;
      category: string;
      statRewards: string;
      xp: number;
      gold: number;
      targetValue: number;
      unit: string;
      timerSeconds: number | null;
    }[] = [
      {
        title: 'Pushups',
        description: 'Complete your pushup set. Keep form tight.',
        category: 'physical',
        statRewards: JSON.stringify({ str: 1 }),
        xp: 20,
        gold: 5,
        targetValue: 10,
        unit: 'reps',
        timerSeconds: null,
      },
      {
        title: '10-Minute Walk',
        description: 'Walk or light jog to build stamina.',
        category: 'physical',
        statRewards: JSON.stringify({ vit: 1 }),
        xp: 20,
        gold: 5,
        targetValue: 10,
        unit: 'minutes',
        timerSeconds: 600,
      },
      {
        title: 'Read for 15 Minutes',
        description: 'Read anything that sharpens your mind.',
        category: 'intelligence',
        statRewards: JSON.stringify({ int: 1 }),
        xp: 15,
        gold: 4,
        targetValue: 15,
        unit: 'minutes',
        timerSeconds: 900,
      },
    ];

    for (const quest of starterQuests) {
      const result = await db.runAsync(
        `INSERT INTO quest_template
          (title, description, category, stat_rewards, xp, gold, target_value, unit, timer_seconds, proof_type, daily_cap, active)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'none', NULL, 1)`,
        quest.title,
        quest.description,
        quest.category,
        quest.statRewards,
        quest.xp,
        quest.gold,
        quest.targetValue,
        quest.unit,
        quest.timerSeconds
      );

      await db.runAsync(
        `INSERT INTO quest_instance (template_id, date, status, proof_uri, completed_at)
         VALUES (?, ?, 'pending', NULL, NULL)`,
        result.lastInsertRowId,
        todayIsoDate()
      );
    }

    await db.runAsync(
      `INSERT INTO reward (title, gold_cost, active) VALUES (?, ?, 1)`,
      'Extra 30 min gaming',
      40
    );
    await db.runAsync(
      `INSERT INTO reward (title, gold_cost, active) VALUES (?, ?, 1)`,
      'Anime episode night',
      60
    );

    currentDbVersion = 1;
  }

  if (currentDbVersion === 1) {
    const templates = await db.getAllAsync<{ id: number }>('SELECT id FROM quest_template ORDER BY id ASC');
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

    await db.runAsync(
      `INSERT INTO weekly_boss (week_start, title, target, xp, gold, status)
       VALUES (?, ?, ?, ?, ?, 'pending')`,
      startOfWeekIsoDate(),
      'Beat yesterday\'s pushup record',
      15,
      80,
      25
    );

    currentDbVersion = 2;
  }

  if (currentDbVersion === 2) {
    // Ensure demo archive rows exist even if an earlier seed was skipped.
    const history = await db.getFirstAsync<{ count: number }>(
      `SELECT COUNT(*) AS count FROM quest_instance
       WHERE status IN ('completed', 'missed', 'approved')`
    );
    const bosses = await db.getFirstAsync<{ count: number }>(
      `SELECT COUNT(*) AS count FROM weekly_boss`
    );

    if ((history?.count ?? 0) === 0) {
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

    if ((bosses?.count ?? 0) === 0) {
      await db.runAsync(
        `INSERT INTO weekly_boss (week_start, title, target, xp, gold, status)
         VALUES (?, ?, ?, ?, ?, 'pending')`,
        startOfWeekIsoDate(),
        'Beat yesterday\'s pushup record',
        15,
        80,
        25
      );
    }

    currentDbVersion = 3;
  }

  if (currentDbVersion === 3) {
    // Repair legacy `int` → `intel` before any statements that name `intel`.
    await ensureStatsSchema(db);

    const pbCount = await db.getFirstAsync<{ count: number }>(
      `SELECT COUNT(*) AS count FROM personal_best`
    );

    if ((pbCount?.count ?? 0) === 0) {
      const today = todayIsoDate();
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
      `UPDATE hunter
       SET streak = 2, longest_streak = 4, xp = 35, gold = 50
       WHERE id = 1`
    );
    await db.runAsync(
      `UPDATE stats
       SET str = 3, agi = 2, vit = 3, intel = 2, discipline = 2
       WHERE hunter_id = 1`
    );

    // Local Admin gate seed (plain text — not production auth). Do not change for existing installs.
    await db.runAsync(
      `UPDATE settings SET admin_pin_hash = ? WHERE id = 1`,
      '1234'
    );

    currentDbVersion = 4;
  }

  if (currentDbVersion === 4) {
    // Deduplicate (template_id, date) by meaning, not MIN(id), then enforce uniqueness.
    // All deletes/merges + index creation run in one transaction for install safety.
    await db.withTransactionAsync(async () => {
      const rows = await db.getAllAsync<QuestInstanceDedupeRow>(
        `SELECT id, template_id, date, status, proof_uri, completed_at
         FROM quest_instance`
      );

      const plans = planQuestInstanceDedupe(rows);

      for (const plan of plans) {
        const kept = rows.find((row) => row.id === plan.keepId);
        const needsMerge =
          kept != null &&
          (kept.status !== plan.merged.status ||
            kept.proof_uri !== plan.merged.proofUri ||
            kept.completed_at !== plan.merged.completedAt);

        if (needsMerge) {
          await db.runAsync(
            `UPDATE quest_instance
             SET status = ?, proof_uri = ?, completed_at = ?
             WHERE id = ?`,
            plan.merged.status,
            plan.merged.proofUri,
            plan.merged.completedAt,
            plan.keepId
          );
        }

        for (const deleteId of plan.deleteIds) {
          await db.runAsync(`DELETE FROM quest_instance WHERE id = ?`, deleteId);
        }
      }

      await db.execAsync(`
CREATE UNIQUE INDEX IF NOT EXISTS idx_quest_instance_template_date
  ON quest_instance(template_id, date);
`);
    });

    currentDbVersion = 5;
  }

  if (currentDbVersion === 5) {
    // Phase 2: rollover cursor + durable daily outcomes for streak recalculation.
    // Legacy rest_day was seeded as 0 (unused). ISO weekdays are 1–7 (Mon–Sun);
    // normalize invalid values to Sunday (7), the product default.
    await ensurePhase2Schema(db);
    await db.runAsync(
      `UPDATE settings
       SET rest_day = 7
       WHERE rest_day < 1 OR rest_day > 7`
    );

    currentDbVersion = 6;
  }

  if (currentDbVersion === 6) {
    // Repair DBs that jumped to user_version 6 without applying Phase 2 DDL
    // (e.g. DATABASE_VERSION was bumped before migration steps landed).
    await ensurePhase2Schema(db);
    await db.runAsync(
      `UPDATE settings
       SET rest_day = 7
       WHERE rest_day < 1 OR rest_day > 7`
    );

    currentDbVersion = 7;
  }

  if (currentDbVersion === 7) {
    // Phase 3: snapshot gold_cost + reward_title on reward_request; resolved_at.
    await ensurePhase3Schema(db);
    currentDbVersion = 8;
  }

  if (currentDbVersion === 8) {
    // Phase 4: proof submission metadata + proof-required demo templates.
    await ensurePhase4Schema(db);
    await ensureProofQuestTemplates(db);
    currentDbVersion = 9;
  }

  if (currentDbVersion === 9) {
    // Phase 5: rank requirements, trials, advancement history + default ladder seeds.
    await ensurePhase5Schema(db);
    await ensureRankRequirementSeeds(db);
    currentDbVersion = 10;
  }

  if (currentDbVersion === 10) {
    // Phase 5.1: snapshot requirement fields onto rank_trial (additive).
    await ensurePhase5Schema(db);
    currentDbVersion = 11;
  }

  if (currentDbVersion === 11) {
    // Phase 6: weekly boss config/objectives + special quests.
    await ensurePhase6Schema(db);
    currentDbVersion = 12;
  }

  if (currentDbVersion === 12) {
    // Phase 7: parent workload caps + safety defaults in settings.daily_caps.
    await ensurePhase7Schema(db);
    currentDbVersion = 13;
  }

  if (currentDbVersion !== DATABASE_VERSION) {
    throw new Error(
      `DB migration incomplete: reached version ${currentDbVersion}, expected ${DATABASE_VERSION}`
    );
  }

  // Always persist the version we actually reached — never jump ahead of applied steps.
  await db.execAsync(`PRAGMA user_version = ${currentDbVersion}`);
  }

  // Always re-check — catches version jumps / web VFS DDL that did not persist.
  await ensureStatsSchema(db);
  await ensurePhase2Schema(db);
  await ensurePhase3Schema(db);
  await ensurePhase4Schema(db);
  await ensureProofQuestTemplates(db);
  await ensurePhase5Schema(db);
  await ensureRankRequirementSeeds(db);
  await ensurePhase6Schema(db);
  await ensurePhase7Schema(db);
}
