import type { SQLiteDatabase } from 'expo-sqlite';

import { withDbTransaction } from '@/db/with-db-transaction';
import {
  computeStreakFromOutcomes,
  datesToProcessForRollover,
  evaluateDayOutcome,
  localDateGapDays,
  MAX_AUTO_ROLLOVER_GAP_DAYS,
  type DayOutcomeKind,
  type DayOutcomeRecord,
} from '@/game/daily-outcome';
import {
  compareLocalDates,
  eachLocalDateInclusive,
  getLocalDateString,
  getLocalIsoWeekday,
  getPreviousLocalDate,
} from '@/utils/local-date';

export type EnsureDailyRolloverResult = {
  today: string;
  initialized: boolean;
  processedDates: string[];
  streak: number;
  longestStreak: number;
  freezeReason: RolloverFreezeReason | null;
};

export type RolloverFreezeReason = 'clock_rollback' | 'gap_hold';

export type RolloverFreezeState = {
  freezeReason: RolloverFreezeReason | null;
  holdSince: string | null;
  cursor: string | null;
  deviceDate: string;
  daysAffected: number;
  message: string | null;
};

export type PlayFreezeResult =
  | { ok: true }
  | {
      ok: false;
      code: 'frozen' | 'clock_rollback' | 'gap_hold';
      message: string;
      freezeReason: RolloverFreezeReason;
    };

export type RolloverGapDecision = 'missed' | 'excused' | 'date_was_wrong';

export type ResolveRolloverGapInput = {
  decision: RolloverGapDecision;
  pinConfirmed: boolean;
  deviceDateConfirmed: boolean;
  today?: string;
};

export type ResolveRolloverGapResult =
  | {
      ok: true;
      kind: RolloverGapDecision;
      processedDates: string[];
      cursor: string;
      streak: number;
      longestStreak: number;
    }
  | {
      ok: false;
      code:
        | 'pin_required'
        | 'confirm_required'
        | 'no_hold'
        | 'date_not_plausible'
        | 'invalid_decision'
        | 'hunter_not_found';
      message: string;
    };

export type RecoverClockRollbackInput = {
  pinConfirmed: boolean;
  deviceDateConfirmed: boolean;
  today?: string;
};

export type RecoverClockRollbackResult =
  | {
      ok: true;
      kind: 'recovered';
      cursor: string;
      removedOutcomeDates: string[];
      streak: number;
      longestStreak: number;
    }
  | {
      ok: false;
      code: 'pin_required' | 'confirm_required' | 'not_rollback' | 'hunter_not_found';
      message: string;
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
  rollover_hold_since: string | null;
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
 *
 * Gaps larger than {@link MAX_AUTO_ROLLOVER_GAP_DAYS} persist a hold until PIN resolve.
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
    freezeReason: null,
  };

  await db.withTransactionAsync(async () => {
    const settings = await getSettings(db);
    const restDay = normalizeRestDay(settings.rest_day);

    if (settings.last_rollover_date == null) {
      await db.runAsync(
        `UPDATE settings SET last_rollover_date = ?, rest_day = ?, rollover_hold_since = NULL WHERE id = 1`,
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
        freezeReason: null,
      };
      return;
    }

    const cursor = settings.last_rollover_date;

    // Device clock / timezone moved backward: never rewind here (PIN recovery does).
    if (compareLocalDates(today, cursor) < 0) {
      const streaks = await syncHunterStreakFromHistory(db);
      result = {
        today,
        initialized: false,
        processedDates: [],
        streak: streaks.streak,
        longestStreak: streaks.longestStreak,
        freezeReason: 'clock_rollback',
      };
      return;
    }

    // Persisted hold blocks auto-processing until PIN resolve — even if the clock moved.
    if (settings.rollover_hold_since != null) {
      const streaks = await syncHunterStreakFromHistory(db);
      result = {
        today,
        initialized: false,
        processedDates: [],
        streak: streaks.streak,
        longestStreak: streaks.longestStreak,
        freezeReason: 'gap_hold',
      };
      return;
    }

    const gap = localDateGapDays(cursor, today);
    if (gap > MAX_AUTO_ROLLOVER_GAP_DAYS) {
      await db.runAsync(
        `UPDATE settings SET rollover_hold_since = ? WHERE id = 1`,
        cursor
      );
      const streaks = await syncHunterStreakFromHistory(db);
      result = {
        today,
        initialized: false,
        processedDates: [],
        streak: streaks.streak,
        longestStreak: streaks.longestStreak,
        freezeReason: 'gap_hold',
      };
      return;
    }

    const dates = datesToProcessForRollover(cursor, today);
    const processed: string[] = [];

    for (const date of dates) {
      const already = await db.getFirstAsync<{ date: string; outcome: string }>(
        `SELECT date, outcome FROM daily_outcome WHERE date = ?`,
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
      freezeReason: null,
    };
  });

  return result;
}

async function processHistoricalDate(
  db: SQLiteDatabase,
  date: string,
  restDay: number
): Promise<void> {
  const existing = await db.getFirstAsync<OutcomeRow>(
    `SELECT date, outcome, shield_applied FROM daily_outcome WHERE date = ?`,
    date
  );
  if (existing?.outcome === 'success') {
    return;
  }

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

  await upsertDayOutcome(db, date, outcome, existing?.shield_applied === 1);
}

/**
 * Recompute a single day's outcome from live quest rows (late approval path).
 * Preserves rest, excused, and success. Never overwrites success.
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

  // Historical rest / excused stay neutral. Success is never overwritten.
  if (
    existing.outcome === 'rest' ||
    existing.outcome === 'excused' ||
    existing.outcome === 'success'
  ) {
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

export async function getRolloverFreezeState(
  db: SQLiteDatabase,
  today: string = getLocalDateString()
): Promise<RolloverFreezeState> {
  const settings = await getSettings(db);
  const cursor = settings.last_rollover_date;
  const holdSince = settings.rollover_hold_since;

  if (cursor != null && compareLocalDates(today, cursor) < 0) {
    return {
      freezeReason: 'clock_rollback',
      holdSince,
      cursor,
      deviceDate: today,
      daysAffected: 0,
      message: 'Check your device date. Venture is frozen until the calendar matches your last session.',
    };
  }

  if (holdSince != null) {
    const yesterday = getPreviousLocalDate(today);
    const rangeEnd =
      compareLocalDates(yesterday, holdSince) < 0 ? holdSince : yesterday;
    const daysAffected = eachLocalDateInclusive(holdSince, rangeEnd).length;
    return {
      freezeReason: 'gap_hold',
      holdSince,
      cursor,
      deviceDate: today,
      daysAffected,
      message:
        'Missed days need a parent review. Open Admin, enter your PIN, then confirm the device date.',
    };
  }

  return {
    freezeReason: null,
    holdSince: null,
    cursor,
    deviceDate: today,
    daysAffected: 0,
    message: null,
  };
}

export async function assertNotFrozenForPlay(
  db: SQLiteDatabase,
  today: string = getLocalDateString()
): Promise<PlayFreezeResult> {
  const state = await getRolloverFreezeState(db, today);
  if (state.freezeReason == null) {
    return { ok: true };
  }
  return {
    ok: false,
    code: 'frozen',
    freezeReason: state.freezeReason,
    message:
      state.message ??
      (state.freezeReason === 'clock_rollback'
        ? 'Check your device date.'
        : 'Missed days need a parent review.'),
  };
}

export async function previewRolloverGapResolve(
  db: SQLiteDatabase,
  input: { today?: string } = {}
): Promise<{
  deviceDate: string;
  daysAffected: number;
  holdSince: string;
  cursor: string | null;
}> {
  const today = input.today ?? getLocalDateString();
  const settings = await getSettings(db);
  const holdSince = settings.rollover_hold_since ?? settings.last_rollover_date ?? today;
  const yesterday = getPreviousLocalDate(today);
  const rangeEnd = compareLocalDates(yesterday, holdSince) < 0 ? holdSince : yesterday;
  const daysAffected = eachLocalDateInclusive(holdSince, rangeEnd).length;
  return {
    deviceDate: today,
    daysAffected,
    holdSince,
    cursor: settings.last_rollover_date,
  };
}

/**
 * Parent PIN resolve for a persisted gap hold.
 * Entire resolve runs in one transaction — failure leaves no partial dates.
 */
export async function resolveRolloverGap(
  db: SQLiteDatabase,
  input: ResolveRolloverGapInput
): Promise<ResolveRolloverGapResult> {
  if (!input.pinConfirmed) {
    return { ok: false, code: 'pin_required', message: 'Admin PIN confirmation is required' };
  }
  if (!input.deviceDateConfirmed) {
    return {
      ok: false,
      code: 'confirm_required',
      message: 'Confirm the device date and days affected before resolving',
    };
  }

  const today = input.today ?? getLocalDateString();
  let outcome: ResolveRolloverGapResult = {
    ok: false,
    code: 'no_hold',
    message: 'No rollover hold to resolve',
  };

  await withDbTransaction(db, async (txn) => {
    const settings = await getSettings(txn);
    if (settings.rollover_hold_since == null) {
      outcome = { ok: false, code: 'no_hold', message: 'No rollover hold to resolve' };
      return;
    }

    const holdSince = settings.rollover_hold_since;
    const cursor = settings.last_rollover_date ?? holdSince;
    const restDay = normalizeRestDay(settings.rest_day);

    if (input.decision === 'date_was_wrong') {
      if (!isDatePlausibleForWrongDateClear(cursor, today)) {
        outcome = {
          ok: false,
          code: 'date_not_plausible',
          message: 'Device date is still too far ahead of the last session',
        };
        return;
      }

      await txn.runAsync(`UPDATE settings SET rollover_hold_since = NULL WHERE id = 1`);
      const streaks = await syncHunterStreakFromHistory(txn);
      outcome = {
        ok: true,
        kind: 'date_was_wrong',
        processedDates: [],
        cursor,
        streak: streaks.streak,
        longestStreak: streaks.longestStreak,
      };
      return;
    }

    if (input.decision !== 'missed' && input.decision !== 'excused') {
      outcome = { ok: false, code: 'invalid_decision', message: 'Unknown resolve decision' };
      return;
    }

    const yesterday = getPreviousLocalDate(today);
    const dates =
      compareLocalDates(yesterday, holdSince) < 0
        ? []
        : eachLocalDateInclusive(holdSince, yesterday);
    const processed: string[] = [];

    for (const date of dates) {
      if (input.decision === 'missed') {
        await processHistoricalDate(txn, date, restDay);
      } else {
        await processExcusedDate(txn, date, restDay);
      }
      processed.push(date);
    }

    await txn.runAsync(
      `UPDATE settings SET last_rollover_date = ?, rollover_hold_since = NULL WHERE id = 1`,
      today
    );
    const streaks = await syncHunterStreakFromHistory(txn);
    outcome = {
      ok: true,
      kind: input.decision,
      processedDates: processed,
      cursor: today,
      streak: streaks.streak,
      longestStreak: streaks.longestStreak,
    };
  });

  return outcome;
}

async function processExcusedDate(
  db: SQLiteDatabase,
  date: string,
  restDay: number
): Promise<void> {
  const existing = await db.getFirstAsync<OutcomeRow>(
    `SELECT date, outcome, shield_applied FROM daily_outcome WHERE date = ?`,
    date
  );
  if (existing?.outcome === 'success') {
    return;
  }

  const isRestDay = getLocalIsoWeekday(date) === restDay;
  if (isRestDay) {
    await upsertDayOutcome(db, date, 'rest', existing?.shield_applied === 1);
    return;
  }

  await db.runAsync(
    `UPDATE quest_instance
     SET status = 'missed'
     WHERE date = ? AND status = 'pending'`,
    date
  );

  const instances = await db.getAllAsync<InstanceStatusRow>(
    `SELECT id, status, proof_uri FROM quest_instance WHERE date = ?`,
    date
  );
  const evaluated = evaluateDayOutcome({
    isRestDay: false,
    statuses: instances.map((row) => row.status),
  });

  if (evaluated === 'success') {
    await upsertDayOutcome(db, date, 'success', existing?.shield_applied === 1);
  } else {
    await upsertDayOutcome(db, date, 'excused', existing?.shield_applied === 1);
  }
}

function isDatePlausibleForWrongDateClear(cursor: string, today: string): boolean {
  if (compareLocalDates(today, cursor) < 0) {
    return false;
  }
  return localDateGapDays(cursor, today) <= MAX_AUTO_ROLLOVER_GAP_DAYS;
}

/**
 * PIN recovery when device date is earlier than the cursor.
 * Exception to never-rewind: moves cursor to today, deletes outcomes after today,
 * keeps today and earlier closed, recomputes streak. Single transaction.
 */
export async function recoverClockRollback(
  db: SQLiteDatabase,
  input: RecoverClockRollbackInput
): Promise<RecoverClockRollbackResult> {
  if (!input.pinConfirmed) {
    return { ok: false, code: 'pin_required', message: 'Admin PIN confirmation is required' };
  }
  if (!input.deviceDateConfirmed) {
    return {
      ok: false,
      code: 'confirm_required',
      message: 'Confirm the device date before recovering',
    };
  }

  const today = input.today ?? getLocalDateString();
  let outcome: RecoverClockRollbackResult = {
    ok: false,
    code: 'not_rollback',
    message: 'Device date is not earlier than the rollover cursor',
  };

  await withDbTransaction(db, async (txn) => {
    const settings = await getSettings(txn);
    const cursor = settings.last_rollover_date;
    if (cursor == null || compareLocalDates(today, cursor) >= 0) {
      outcome = {
        ok: false,
        code: 'not_rollback',
        message: 'Device date is not earlier than the rollover cursor',
      };
      return;
    }

    const future = await txn.getAllAsync<{ date: string }>(
      `SELECT date FROM daily_outcome WHERE date > ? ORDER BY date ASC`,
      today
    );
    const removedOutcomeDates = future.map((row) => row.date);

    await txn.runAsync(`DELETE FROM daily_outcome WHERE date > ?`, today);
    await txn.runAsync(
      `UPDATE settings SET last_rollover_date = ?, rollover_hold_since = NULL WHERE id = 1`,
      today
    );

    const streaks = await syncHunterStreakFromHistory(txn);
    outcome = {
      ok: true,
      kind: 'recovered',
      cursor: today,
      removedOutcomeDates,
      streak: streaks.streak,
      longestStreak: streaks.longestStreak,
    };
  });

  return outcome;
}

export async function isDateClosed(
  db: SQLiteDatabase,
  date: string
): Promise<boolean> {
  const existing = await db.getFirstAsync<{ date: string }>(
    `SELECT date FROM daily_outcome WHERE date = ?`,
    date
  );
  if (existing) {
    return true;
  }

  const settings = await getSettings(db);
  if (
    settings.last_rollover_date != null &&
    compareLocalDates(date, settings.last_rollover_date) < 0
  ) {
    return true;
  }
  return false;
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

  await db
    .withTransactionAsync(async () => {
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
    })
    .catch((error) => {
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
  const existing = await db.getFirstAsync<OutcomeRow>(
    `SELECT date, outcome, shield_applied FROM daily_outcome WHERE date = ?`,
    date
  );
  if (existing?.outcome === 'success') {
    return;
  }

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
    `SELECT rest_day, last_rollover_date, rollover_hold_since FROM settings WHERE id = 1`
  );
  return {
    rest_day: row?.rest_day ?? 7,
    last_rollover_date: row?.last_rollover_date ?? null,
    rollover_hold_since: row?.rollover_hold_since ?? null,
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
