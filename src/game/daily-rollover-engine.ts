import type { SQLiteDatabase } from 'expo-sqlite';

import {
  computeStreakFromOutcomes,
  evaluateDayOutcome,
  datesToProcessForRollover,
  type DayOutcomeKind,
  type DayOutcomeRecord,
} from '@/game/daily-outcome';
import {
  compareLocalDates,
  getLocalDateString,
  getLocalIsoWeekday,
} from '@/utils/local-date';

export type EnsureDailyRolloverResult = {
  today: string;
  initialized: boolean;
  processedDates: string[];
  streak: number;
  longestStreak: number;
};

export type ApplyShieldResult =
  | { ok: true; date: string; shieldsRemaining: number; streak: number; longestStreak: number }
  | {
      ok: false;
      code:
        | 'date_not_failed'
        | 'shield_already_applied'
        | 'no_shields'
        | 'outcome_missing'
        | 'hunter_not_found';
      message: string;
    };

type SettingsRow = {
  rest_day: number;
  last_rollover_date: string | null;
};

type InstanceStatusRow = {
  id: number;
  status: string;
  proof_uri: string | null;
};

type OutcomeRow = {
  date: string;
  outcome: DayOutcomeKind;
  shield_applied: number;
};

/**
 * Single-flight gate so Status + Quests cannot close the same dates twice.
 */
let inflight: Promise<EnsureDailyRolloverResult> | null = null;
let inflightToday: string | null = null;

export function resetDailyRolloverGate(): void {
  inflight = null;
  inflightToday = null;
}

/**
 * Catch up historical days through yesterday, then acknowledge today as the cursor.
 * Must run before `ensureTodayQuests`.
 */
export function ensureDailyRollover(
  db: SQLiteDatabase,
  today: string = getLocalDateString()
): Promise<EnsureDailyRolloverResult> {
  if (inflight && inflightToday === today) {
    return inflight;
  }

  inflightToday = today;
  const run = ensureDailyRolloverOnce(db, today).finally(() => {
    if (inflight === run) {
      inflight = null;
      inflightToday = null;
    }
  });
  inflight = run;
  return run;
}

async function ensureDailyRolloverOnce(
  db: SQLiteDatabase,
  today: string
): Promise<EnsureDailyRolloverResult> {
  let result: EnsureDailyRolloverResult = {
    today,
    initialized: false,
    processedDates: [],
    streak: 0,
    longestStreak: 0,
  };

  await db.withTransactionAsync(async () => {
    const settings = await getSettings(db);
    const restDay = normalizeRestDay(settings.rest_day);

    if (settings.last_rollover_date == null) {
      await db.runAsync(
        `UPDATE settings SET last_rollover_date = ?, rest_day = ? WHERE id = 1`,
        today,
        restDay
      );
      const streaks = await syncHunterStreakFromHistory(db);
      result = {
        today,
        initialized: true,
        processedDates: [],
        streak: streaks.streak,
        longestStreak: streaks.longestStreak,
      };
      return;
    }

    // Device clock / timezone moved backward: never rewind the cursor or
    // retroactively close dates that were skipped at feature init.
    if (compareLocalDates(today, settings.last_rollover_date) < 0) {
      const streaks = await syncHunterStreakFromHistory(db);
      result = {
        today,
        initialized: false,
        processedDates: [],
        streak: streaks.streak,
        longestStreak: streaks.longestStreak,
      };
      return;
    }

    const dates = datesToProcessForRollover(settings.last_rollover_date, today);
    const processed: string[] = [];

    for (const date of dates) {
      const already = await db.getFirstAsync<{ date: string }>(
        `SELECT date FROM daily_outcome WHERE date = ?`,
        date
      );
      if (already) {
        processed.push(date);
        continue;
      }

      await processHistoricalDate(db, date, restDay);
      processed.push(date);
    }

    await db.runAsync(`UPDATE settings SET last_rollover_date = ? WHERE id = 1`, today);
    const streaks = await syncHunterStreakFromHistory(db);

    result = {
      today,
      initialized: false,
      processedDates: processed,
      streak: streaks.streak,
      longestStreak: streaks.longestStreak,
    };
  });

  return result;
}

async function processHistoricalDate(
  db: SQLiteDatabase,
  date: string,
  restDay: number
): Promise<void> {
  const isRestDay = getLocalIsoWeekday(date) === restDay;

  if (!isRestDay) {
    await db.runAsync(
      `UPDATE quest_instance
       SET status = 'missed'
       WHERE date = ? AND status = 'pending'`,
      date
    );
  }

  const instances = await db.getAllAsync<InstanceStatusRow>(
    `SELECT id, status, proof_uri FROM quest_instance WHERE date = ?`,
    date
  );

  const outcome = evaluateDayOutcome({
    isRestDay,
    statuses: instances.map((row) => row.status),
  });

  await upsertDayOutcome(db, date, outcome, false);
}

/**
 * Recompute a single day's outcome from live quest rows (late approval path).
 * Preserves an existing shield flag. No-ops if the day was never rolled.
 */
export async function refreshDayOutcomeAndStreak(
  db: SQLiteDatabase,
  date: string
): Promise<void> {
  await db.withTransactionAsync(async () => {
    await refreshDayOutcomeAndStreakInTxn(db, date);
  });
}

export async function refreshDayOutcomeAndStreakInTxn(
  db: SQLiteDatabase,
  date: string
): Promise<void> {
  const existing = await db.getFirstAsync<OutcomeRow>(
    `SELECT date, outcome, shield_applied FROM daily_outcome WHERE date = ?`,
    date
  );
  if (!existing) {
    return;
  }

  // Historical rest days stay neutral. Do not reinterpret them (or convert
  // prior active days into rest) when the parent later changes rest_day.
  if (existing.outcome === 'rest') {
    await syncHunterStreakFromHistory(db);
    return;
  }

  const instances = await db.getAllAsync<InstanceStatusRow>(
    `SELECT id, status, proof_uri FROM quest_instance WHERE date = ?`,
    date
  );

  const outcome = evaluateDayOutcome({
    isRestDay: false,
    statuses: instances.map((row) => row.status),
  });

  await upsertDayOutcome(db, date, outcome, existing.shield_applied === 1);
  await syncHunterStreakFromHistory(db);
}

export async function applyShieldToFailedDate(
  db: SQLiteDatabase,
  date: string
): Promise<ApplyShieldResult> {
  let result: ApplyShieldResult = {
    ok: false,
    code: 'outcome_missing',
    message: `No daily outcome for ${date}`,
  };

  await db.withTransactionAsync(async () => {
    const outcome = await db.getFirstAsync<OutcomeRow>(
      `SELECT date, outcome, shield_applied FROM daily_outcome WHERE date = ?`,
      date
    );

    if (!outcome) {
      result = {
        ok: false,
        code: 'outcome_missing',
        message: `No daily outcome for ${date}`,
      };
      return;
    }

    if (outcome.outcome !== 'failed') {
      result = {
        ok: false,
        code: 'date_not_failed',
        message: `Date ${date} is ${outcome.outcome}, expected failed`,
      };
      return;
    }

    if (outcome.shield_applied === 1) {
      result = {
        ok: false,
        code: 'shield_already_applied',
        message: `Shield already applied to ${date}`,
      };
      return;
    }

    const hunter = await db.getFirstAsync<{ shields: number }>(
      `SELECT shields FROM hunter WHERE id = 1`
    );
    if (!hunter) {
      result = {
        ok: false,
        code: 'hunter_not_found',
        message: 'Hunter row is missing',
      };
      return;
    }

    if (hunter.shields <= 0) {
      result = {
        ok: false,
        code: 'no_shields',
        message: 'No shields available',
      };
      return;
    }

    // Claim the date first so a concurrent apply cannot double-spend shields.
    const protectedRow = await db.runAsync(
      `UPDATE daily_outcome
       SET shield_applied = 1, updated_at = ?
       WHERE date = ? AND outcome = 'failed' AND shield_applied = 0`,
      new Date().toISOString(),
      date
    );
    if (protectedRow.changes === 0) {
      result = {
        ok: false,
        code: 'shield_already_applied',
        message: `Shield already applied to ${date}`,
      };
      return;
    }

    const spent = await db.runAsync(
      `UPDATE hunter
       SET shields = shields - 1
       WHERE id = 1 AND shields > 0`
    );
    if (spent.changes === 0) {
      // Roll the whole transaction back by throwing after the failed spend.
      throw new ShieldApplyRollbackError('no_shields', 'No shields available');
    }

    const streaks = await syncHunterStreakFromHistory(db);
    const remaining = await db.getFirstAsync<{ shields: number }>(
      `SELECT shields FROM hunter WHERE id = 1`
    );

    result = {
      ok: true,
      date,
      shieldsRemaining: remaining?.shields ?? 0,
      streak: streaks.streak,
      longestStreak: streaks.longestStreak,
    };
  }).catch((error) => {
    if (error instanceof ShieldApplyRollbackError) {
      result = {
        ok: false,
        code: error.code,
        message: error.message,
      };
      return;
    }
    throw error;
  });

  return result;
}

class ShieldApplyRollbackError extends Error {
  readonly code: 'no_shields';

  constructor(code: 'no_shields', message: string) {
    super(message);
    this.name = 'ShieldApplyRollbackError';
    this.code = code;
  }
}

async function upsertDayOutcome(
  db: SQLiteDatabase,
  date: string,
  outcome: DayOutcomeKind,
  shieldApplied: boolean
): Promise<void> {
  await db.runAsync(
    `INSERT INTO daily_outcome (date, outcome, shield_applied, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(date) DO UPDATE SET
       outcome = excluded.outcome,
       shield_applied = excluded.shield_applied,
       updated_at = excluded.updated_at`,
    date,
    outcome,
    shieldApplied ? 1 : 0,
    new Date().toISOString()
  );
}

async function syncHunterStreakFromHistory(
  db: SQLiteDatabase
): Promise<{ streak: number; longestStreak: number }> {
  const rows = await db.getAllAsync<OutcomeRow>(
    `SELECT date, outcome, shield_applied FROM daily_outcome ORDER BY date ASC`
  );

  const records: DayOutcomeRecord[] = rows.map((row) => ({
    date: row.date,
    outcome: row.outcome,
    shieldApplied: row.shield_applied === 1,
  }));

  const computed = computeStreakFromOutcomes(records);
  const hunter = await db.getFirstAsync<{ streak: number; longest_streak: number }>(
    `SELECT streak, longest_streak FROM hunter WHERE id = 1`
  );

  const longestStreak = Math.max(hunter?.longest_streak ?? 0, computed.longest);

  await db.runAsync(
    `UPDATE hunter
     SET streak = ?, longest_streak = ?
     WHERE id = 1`,
    computed.streak,
    longestStreak
  );

  return { streak: computed.streak, longestStreak };
}

async function getSettings(db: SQLiteDatabase): Promise<SettingsRow> {
  const row = await db.getFirstAsync<SettingsRow>(
    `SELECT rest_day, last_rollover_date FROM settings WHERE id = 1`
  );
  return {
    rest_day: row?.rest_day ?? 7,
    last_rollover_date: row?.last_rollover_date ?? null,
  };
}

/** Coerce legacy/invalid values to Sunday (7). Valid range is ISO 1–7. */
export function normalizeRestDay(value: number): number {
  if (!Number.isInteger(value) || value < 1 || value > 7) {
    return 7;
  }
  return value;
}

export async function getRestDaySetting(db: SQLiteDatabase): Promise<number> {
  const settings = await getSettings(db);
  return normalizeRestDay(settings.rest_day);
}

export async function setRestDaySetting(db: SQLiteDatabase, isoWeekday: number): Promise<void> {
  if (!Number.isInteger(isoWeekday) || isoWeekday < 1 || isoWeekday > 7) {
    throw new Error(`Invalid ISO weekday: ${isoWeekday}`);
  }
  await db.runAsync(`UPDATE settings SET rest_day = ? WHERE id = 1`, isoWeekday);
}
