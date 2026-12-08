import type { SQLiteDatabase } from 'expo-sqlite';

import {
  DEFAULT_HUNTER_NAME,
  DEFAULT_RANK,
  DEFAULT_TITLE,
} from '@/constants/game';
import {
  planQuestInstanceDedupe,
  type QuestInstanceDedupeRow,
} from '@/db/quest-instance-dedupe';

const DATABASE_VERSION = 8;

/** Fallback when a legacy reward_request has no matching reward row. */
export const MISSING_REWARD_TITLE_FALLBACK = '[Missing reward]';
export const MISSING_REWARD_GOLD_FALLBACK = 0;

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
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

    // Demo PIN for admin UI shell (plain for now; hash later)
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

  if (currentDbVersion !== DATABASE_VERSION) {
    throw new Error(
      `DB migration incomplete: reached version ${currentDbVersion}, expected ${DATABASE_VERSION}`
    );
  }

  // Always persist the version we actually reached — never jump ahead of applied steps.
  await db.execAsync(`PRAGMA user_version = ${currentDbVersion}`);
  }

  // Always re-check — catches version jumps / web VFS DDL that did not persist.
  await ensurePhase2Schema(db);
  await ensurePhase3Schema(db);
}
