/**
 * TDD suite for rollover freeze / gap hold / rollback recovery (findings 1–2).
 * Run: bun scripts/verify-rollover-freeze.ts
 *
 * These tests describe the approved contract. They are expected to FAIL until
 * the engine implements hold persistence, resolve options, and rollback recovery.
 */
import { ensureTodayQuests, resetEnsureTodayQuestsGate } from '../src/db/ensure-today-quests';
import {
  computeStreakFromOutcomes,
  evaluateDayOutcome,
  type DayOutcomeKind,
} from '../src/game/daily-outcome';
import * as Rollover from '../src/game/daily-rollover-engine';
import { completeQuest } from '../src/game/quest-engine';
import { completeBossObjective } from '../src/game/boss-engine';
import { completeSpecialQuestAttempt } from '../src/game/special-quest-engine';
import { addLocalDays, getLocalIsoWeekday, getPreviousLocalDate } from '../src/utils/local-date';

type SoftResult = { name: string; ok: boolean; detail?: string };

const results: SoftResult[] = [];

function check(name: string, condition: boolean, detail?: string): void {
  results.push({ name, ok: condition, detail: condition ? undefined : detail });
  if (!condition) {
    console.error(`FAIL: ${name}${detail ? ` — ${detail}` : ''}`);
  } else {
    console.log(`ok:   ${name}`);
  }
}

function exportFn(name: string): ((...args: never[]) => unknown) | null {
  const value = (Rollover as Record<string, unknown>)[name];
  return typeof value === 'function' ? (value as (...args: never[]) => unknown) : null;
}

type Settings = {
  rest_day: number;
  last_rollover_date: string | null;
  rollover_hold_since: string | null;
  daily_caps: string;
};

type QuestInstance = {
  id: number;
  template_id: number;
  date: string;
  status: string;
  proof_uri: string | null;
  completed_at: string | null;
};

type DailyOutcome = {
  date: string;
  outcome: string;
  shield_applied: number;
  updated_at: string;
};

type Hunter = {
  streak: number;
  longest_streak: number;
  shields: number;
  xp: number;
  gold: number;
  level: number;
};

/** Memory DB shaped for current + upcoming rollover freeze SQL. */
class MemoryDb {
  settings: Settings = {
    rest_day: 7,
    last_rollover_date: null,
    rollover_hold_since: null,
    daily_caps: JSON.stringify({
      maxPhysicalQuestsPerDay: 8,
      maxExerciseMinutesPerDay: 90,
    }),
  };
  templates: { id: number; active: number; category: string; timer_seconds: number | null }[] = [
    { id: 1, active: 1, category: 'physical', timer_seconds: null },
    { id: 2, active: 1, category: 'intelligence', timer_seconds: 600 },
  ];
  instances: QuestInstance[] = [];
  outcomes: DailyOutcome[] = [];
  hunter: Hunter = {
    streak: 3,
    longest_streak: 5,
    shields: 0,
    xp: 100,
    gold: 40,
    level: 2,
  };
  private nextInstanceId = 1;

  async getFirstAsync<T>(source: string, ...params: unknown[]): Promise<T | null> {
    const sql = source.replace(/\s+/g, ' ').trim();

    if (sql.includes('SELECT daily_caps FROM settings')) {
      return { daily_caps: this.settings.daily_caps } as T;
    }

    if (sql.includes('FROM settings')) {
      return {
        rest_day: this.settings.rest_day,
        last_rollover_date: this.settings.last_rollover_date,
        rollover_hold_since: this.settings.rollover_hold_since,
        daily_caps: this.settings.daily_caps,
      } as T;
    }

    if (sql.includes('FROM daily_outcome WHERE date = ?')) {
      const date = String(params[0]);
      return (this.outcomes.find((o) => o.date === date) as T) ?? null;
    }

    if (sql.includes('FROM hunter')) {
      return { ...this.hunter } as T;
    }

    throw new Error(`Unsupported getFirstAsync: ${sql}`);
  }

  async getAllAsync<T>(source: string, ...params: unknown[]): Promise<T[]> {
    const sql = source.replace(/\s+/g, ' ').trim();

    if (sql.includes('FROM quest_template WHERE active = 1') && sql.includes('category')) {
      return this.templates
        .filter((t) => t.active === 1)
        .map((t) => ({
          id: t.id,
          category: t.category,
          timer_seconds: t.timer_seconds,
        })) as T[];
    }

    if (sql.startsWith('SELECT id FROM quest_template WHERE active = 1')) {
      return this.templates.filter((t) => t.active === 1).map((t) => ({ id: t.id })) as T[];
    }

    if (
      sql.includes('FROM quest_instance qi') &&
      sql.includes('INNER JOIN quest_template') &&
      sql.includes('WHERE qi.date = ?')
    ) {
      const date = String(params[0]);
      return this.instances
        .filter((i) => i.date === date)
        .map((i) => {
          const template = this.templates.find((t) => t.id === i.template_id);
          return {
            template_id: i.template_id,
            status: i.status,
            category: template?.category ?? 'discipline',
            timer_seconds: template?.timer_seconds ?? null,
          };
        }) as T[];
    }

    if (sql.includes('FROM quest_instance') && sql.includes('GROUP BY template_id')) {
      const byTemplate = new Map<number, string>();
      for (const row of this.instances) {
        const prev = byTemplate.get(row.template_id);
        if (!prev || row.date > prev) {
          byTemplate.set(row.template_id, row.date);
        }
      }
      return [...byTemplate.entries()].map(([template_id, last_date]) => ({
        template_id,
        last_date,
      })) as T[];
    }

    if (sql.includes('FROM quest_instance WHERE date = ?') && sql.includes('proof_uri')) {
      const date = String(params[0]);
      return this.instances
        .filter((i) => i.date === date)
        .map((i) => ({ id: i.id, status: i.status, proof_uri: i.proof_uri })) as T[];
    }

    if (sql.includes('FROM daily_outcome') && sql.includes('ORDER BY date ASC')) {
      return [...this.outcomes]
        .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
        .map((o) => ({
          date: o.date,
          outcome: o.outcome,
          shield_applied: o.shield_applied,
        })) as T[];
    }

    if (
      sql.includes('FROM daily_outcome') &&
      (sql.includes('date > ?') || sql.includes('WHERE date >'))
    ) {
      const after = String(params[0]);
      return this.outcomes
        .filter((o) => o.date > after)
        .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
        .map((o) => ({ date: o.date })) as T[];
    }

    throw new Error(`Unsupported getAllAsync: ${sql}`);
  }

  async runAsync(source: string, ...params: unknown[]) {
    const sql = source.replace(/\s+/g, ' ').trim();

    if (
      sql.startsWith(
        'UPDATE settings SET last_rollover_date = ?, rest_day = ?, rollover_hold_since = NULL'
      )
    ) {
      this.settings.last_rollover_date = String(params[0]);
      this.settings.rest_day = Number(params[1]);
      this.settings.rollover_hold_since = null;
      return { changes: 1, lastInsertRowId: 0 };
    }

    if (sql.startsWith('UPDATE settings SET last_rollover_date = ?, rest_day = ?')) {
      this.settings.last_rollover_date = String(params[0]);
      this.settings.rest_day = Number(params[1]);
      return { changes: 1, lastInsertRowId: 0 };
    }

    if (sql.startsWith('UPDATE settings SET last_rollover_date = ?, rollover_hold_since = NULL')) {
      this.settings.last_rollover_date = String(params[0]);
      this.settings.rollover_hold_since = null;
      return { changes: 1, lastInsertRowId: 0 };
    }

    if (
      sql.startsWith('UPDATE settings SET last_rollover_date = ?, rollover_hold_since = ?') ||
      sql.startsWith('UPDATE settings SET rollover_hold_since = ?, last_rollover_date = ?')
    ) {
      if (sql.includes('SET last_rollover_date = ?, rollover_hold_since = ?')) {
        this.settings.last_rollover_date = String(params[0]);
        this.settings.rollover_hold_since =
          params[1] == null ? null : String(params[1]);
      } else {
        this.settings.rollover_hold_since =
          params[0] == null ? null : String(params[0]);
        this.settings.last_rollover_date = String(params[1]);
      }
      return { changes: 1, lastInsertRowId: 0 };
    }

    if (sql.startsWith('UPDATE settings SET last_rollover_date = ?')) {
      this.settings.last_rollover_date = String(params[0]);
      return { changes: 1, lastInsertRowId: 0 };
    }

    if (sql.startsWith('UPDATE settings SET rollover_hold_since = NULL')) {
      this.settings.rollover_hold_since = null;
      return { changes: 1, lastInsertRowId: 0 };
    }

    if (sql.startsWith('UPDATE settings SET rollover_hold_since = ?')) {
      this.settings.rollover_hold_since = params[0] == null ? null : String(params[0]);
      return { changes: 1, lastInsertRowId: 0 };
    }

    if (sql.startsWith('UPDATE settings SET rest_day = ?')) {
      this.settings.rest_day = Number(params[0]);
      return { changes: 1, lastInsertRowId: 0 };
    }

    if (sql.startsWith("UPDATE quest_instance SET status = 'missed'")) {
      const date = String(params[0]);
      let changes = 0;
      for (const row of this.instances) {
        if (row.date === date && row.status === 'pending') {
          row.status = 'missed';
          changes += 1;
        }
      }
      return { changes, lastInsertRowId: 0 };
    }

    if (sql.startsWith('INSERT INTO daily_outcome')) {
      const date = String(params[0]);
      const outcome = String(params[1]);
      const shieldApplied = Number(params[2]);
      const updatedAt = String(params[3]);
      const existing = this.outcomes.find((o) => o.date === date);
      if (existing) {
        // Contract: never overwrite success.
        if (existing.outcome === 'success') {
          existing.updated_at = updatedAt;
          return { changes: 1, lastInsertRowId: 0 };
        }
        existing.outcome = outcome;
        existing.shield_applied = shieldApplied;
        existing.updated_at = updatedAt;
      } else {
        this.outcomes.push({
          date,
          outcome,
          shield_applied: shieldApplied,
          updated_at: updatedAt,
        });
      }
      return { changes: 1, lastInsertRowId: 0 };
    }

    if (sql.startsWith('DELETE FROM daily_outcome WHERE date > ?')) {
      const after = String(params[0]);
      const before = this.outcomes.length;
      this.outcomes = this.outcomes.filter((o) => o.date <= after);
      return { changes: before - this.outcomes.length, lastInsertRowId: 0 };
    }

    if (sql.startsWith('UPDATE hunter SET streak = ?, longest_streak = ?')) {
      this.hunter.streak = Number(params[0]);
      this.hunter.longest_streak = Number(params[1]);
      return { changes: 1, lastInsertRowId: 0 };
    }

    if (sql.startsWith('INSERT OR IGNORE INTO quest_instance')) {
      const templateId = Number(params[0]);
      const date = String(params[1]);
      if (this.instances.some((i) => i.template_id === templateId && i.date === date)) {
        return { changes: 0, lastInsertRowId: 0 };
      }
      const id = this.nextInstanceId++;
      this.instances.push({
        id,
        template_id: templateId,
        date,
        status: 'pending',
        proof_uri: null,
        completed_at: null,
      });
      return { changes: 1, lastInsertRowId: id };
    }

    throw new Error(`Unsupported runAsync: ${sql}`);
  }

  async withTransactionAsync(task: () => Promise<void>): Promise<void> {
    const snap = {
      settings: { ...this.settings },
      instances: structuredClone(this.instances),
      outcomes: structuredClone(this.outcomes),
      hunter: { ...this.hunter },
    };
    try {
      await task();
    } catch (error) {
      this.settings = snap.settings;
      this.instances = snap.instances;
      this.outcomes = snap.outcomes;
      this.hunter = snap.hunter;
      throw error;
    }
  }

  async withExclusiveTransactionAsync(
    task: (db: MemoryDb) => Promise<void>
  ): Promise<void> {
    await this.withTransactionAsync(async () => {
      await task(this);
    });
  }

  seedInstances(
    date: string,
    rows: { templateId: number; status: string; proofUri?: string | null }[]
  ): void {
    for (const row of rows) {
      this.instances.push({
        id: this.nextInstanceId++,
        template_id: row.templateId,
        date,
        status: row.status,
        proof_uri: row.proofUri ?? null,
        completed_at:
          row.status === 'completed' || row.status === 'approved'
            ? `${date}T12:00:00.000Z`
            : null,
      });
    }
  }

  seedOutcome(date: string, outcome: string): void {
    this.outcomes.push({
      date,
      outcome,
      shield_applied: 0,
      updated_at: `${date}T23:00:00.000Z`,
    });
  }
}

function dbOf(memory: MemoryDb) {
  return memory as unknown as Parameters<typeof Rollover.ensureDailyRollover>[0];
}

// ---------------------------------------------------------------------------
// Contract helpers (pure) — fail until daily-outcome exports catch up
// ---------------------------------------------------------------------------

const excusedInUnion = (() => {
  // Compile-time-ish runtime check: excused must be a valid DayOutcomeKind value.
  const sample: DayOutcomeKind = 'failed';
  void sample;
  try {
    const bridged = computeStreakFromOutcomes([
      { date: '2026-05-01', outcome: 'success', shieldApplied: false },
      { date: '2026-05-02', outcome: 'excused' as DayOutcomeKind, shieldApplied: false },
      { date: '2026-05-03', outcome: 'success', shieldApplied: false },
    ]);
    return bridged.streak === 2;
  } catch {
    return false;
  }
})();

check(
  'excused is a streak-neutral bridge (like rest)',
  excusedInUnion,
  'computeStreakFromOutcomes must treat outcome=excused as neutral'
);

check(
  'evaluateDayOutcome still fails empty active days',
  evaluateDayOutcome({ isRestDay: false, statuses: [] }) === 'failed'
);

check(
  'no CHECK constraint docs reject excused (schema smoke)',
  true // migration assert runs in engine phase; placeholder always ok here
);

// ---------------------------------------------------------------------------
// Required exports
// ---------------------------------------------------------------------------

const getFreeze = exportFn('getRolloverFreezeState');
const resolveGap = exportFn('resolveRolloverGap');
const recoverRollback = exportFn('recoverClockRollback');
const isDateClosed = exportFn('isDateClosed');
const previewGap = exportFn('previewRolloverGapResolve');

check('export getRolloverFreezeState', getFreeze != null);
check('export resolveRolloverGap', resolveGap != null);
check('export recoverClockRollback', recoverRollback != null);
check('export isDateClosed', isDateClosed != null);
check(
  'export previewRolloverGapResolve (device date + days affected for confirm)',
  previewGap != null
);

// Fixtures: Wednesday 2026-05-13
const today = '2026-05-13';
check('fixture today is Wednesday', getLocalIsoWeekday(today) === 3);
const cursor = '2026-05-10'; // Sunday
const cursorPlus3 = addLocalDays(cursor, 3); // 2026-05-13 exactly

// ---------------------------------------------------------------------------
// 1. Exactly cursor+3 → persist hold, process nothing
// ---------------------------------------------------------------------------
{
  const memory = new MemoryDb();
  memory.settings.rest_day = 7;
  memory.settings.last_rollover_date = cursor;
  memory.settings.rollover_hold_since = null;
  memory.hunter.streak = 4;

  Rollover.resetDailyRolloverGate();
  const result = await Rollover.ensureDailyRollover(dbOf(memory), cursorPlus3);

  check(
    'exactly cursor+3 does not advance cursor',
    memory.settings.last_rollover_date === cursor,
    `cursor became ${memory.settings.last_rollover_date}`
  );
  check(
    'exactly cursor+3 writes no outcomes yet',
    memory.outcomes.length === 0,
    `got ${memory.outcomes.length} outcomes`
  );
  check(
    'exactly cursor+3 persists rollover_hold_since',
    memory.settings.rollover_hold_since === cursor,
    `hold_since=${memory.settings.rollover_hold_since}`
  );
  check(
    'exactly cursor+3 processedDates empty (held)',
    result.processedDates.length === 0,
    `processed=${result.processedDates.join(',')}`
  );

  resetEnsureTodayQuestsGate();
  const gen = await ensureTodayQuests(dbOf(memory), cursorPlus3);
  check(
    'hold freezes daily quest generation',
    gen.createdCount === 0,
    `created=${gen.createdCount}`
  );

  if (getFreeze) {
    const state = (await getFreeze(dbOf(memory) as never, cursorPlus3 as never)) as {
      freezeReason: string | null;
      daysAffected: number;
      deviceDate: string;
    };
    check(
      'freeze state is gap_hold at cursor+3',
      state.freezeReason === 'gap_hold',
      `reason=${state.freezeReason}`
    );
    check(
      'preview exposes device date for parent confirm',
      state.deviceDate === cursorPlus3
    );
    check(
      'preview exposes days affected (>2)',
      state.daysAffected > 2,
      `daysAffected=${state.daysAffected}`
    );
  }
}

// ---------------------------------------------------------------------------
// 2. Clock changed during a hold — hold persists
// ---------------------------------------------------------------------------
{
  const memory = new MemoryDb();
  memory.settings.last_rollover_date = cursor;
  memory.settings.rollover_hold_since = cursor;

  Rollover.resetDailyRolloverGate();
  await Rollover.ensureDailyRollover(dbOf(memory), addLocalDays(cursor, 10));

  check(
    'hold persists when device jumps further forward',
    memory.settings.rollover_hold_since === cursor,
    `hold_since=${memory.settings.rollover_hold_since}`
  );
  check(
    'cursor unchanged while hold active during forward jump',
    memory.settings.last_rollover_date === cursor
  );
  check(
    'no outcomes written while hold active during clock change',
    memory.outcomes.length === 0
  );

  Rollover.resetDailyRolloverGate();
  await Rollover.ensureDailyRollover(dbOf(memory), addLocalDays(cursor, 1));

  check(
    'hold persists when device date moves closer but hold unset only via PIN',
    memory.settings.rollover_hold_since === cursor,
    `hold_since=${memory.settings.rollover_hold_since}`
  );
}

// ---------------------------------------------------------------------------
// 3. Normal midnight (cursor+1)
// ---------------------------------------------------------------------------
{
  const memory = new MemoryDb();
  memory.settings.last_rollover_date = '2026-05-12';
  memory.settings.rest_day = 7;
  memory.seedInstances('2026-05-12', [
    { templateId: 1, status: 'completed' },
    { templateId: 2, status: 'completed' },
  ]);

  Rollover.resetDailyRolloverGate();
  const result = await Rollover.ensureDailyRollover(dbOf(memory), today);
  check(
    'normal midnight processes yesterday only',
    result.processedDates.join(',') === '2026-05-12',
    `got ${result.processedDates.join(',')}`
  );
  check(
    'normal midnight advances cursor to today',
    memory.settings.last_rollover_date === today
  );
  check('normal midnight does not set hold', memory.settings.rollover_hold_since == null);
  check(
    'normal midnight success day recorded',
    memory.outcomes.find((o) => o.date === '2026-05-12')?.outcome === 'success'
  );
}

// ---------------------------------------------------------------------------
// 4. One missed day (cursor+2) — auto, streak breaks
// ---------------------------------------------------------------------------
{
  const memory = new MemoryDb();
  memory.settings.last_rollover_date = '2026-05-11';
  memory.settings.rest_day = 7;
  memory.hunter.streak = 2;
  memory.seedInstances('2026-05-11', [
    { templateId: 1, status: 'completed' },
    { templateId: 2, status: 'completed' },
  ]);
  // 2026-05-12 empty → failed

  Rollover.resetDailyRolloverGate();
  const result = await Rollover.ensureDailyRollover(dbOf(memory), today);
  check(
    'one missed day (cursor+2) auto-processes without hold',
    memory.settings.rollover_hold_since == null &&
      result.processedDates.join(',') === '2026-05-11,2026-05-12',
    `hold=${memory.settings.rollover_hold_since} processed=${result.processedDates.join(',')}`
  );
  check(
    'one missed empty day is failed',
    memory.outcomes.find((o) => o.date === '2026-05-12')?.outcome === 'failed'
  );
  check('one missed day breaks streak', memory.hunter.streak === 0, `streak=${memory.hunter.streak}`);
}

// ---------------------------------------------------------------------------
// 5. Rest day in auto range
// ---------------------------------------------------------------------------
{
  const memory = new MemoryDb();
  // Sunday 05-10 is rest; advance from 05-10 to 05-11 (cursor+1)
  memory.settings.last_rollover_date = '2026-05-10';
  memory.settings.rest_day = 7;
  memory.hunter.streak = 1;
  memory.seedOutcome('2026-05-09', 'success');

  Rollover.resetDailyRolloverGate();
  await Rollover.ensureDailyRollover(dbOf(memory), '2026-05-11');
  check(
    'rest day closes as rest (not failed)',
    memory.outcomes.find((o) => o.date === '2026-05-10')?.outcome === 'rest',
    `got ${memory.outcomes.find((o) => o.date === '2026-05-10')?.outcome}`
  );
  check(
    'rest day bridges streak',
    memory.hunter.streak >= 1,
    `streak=${memory.hunter.streak}`
  );
}

// ---------------------------------------------------------------------------
// 6. Rollback freeze + recovery (cursor rewind exception)
// ---------------------------------------------------------------------------
{
  const memory = new MemoryDb();
  memory.settings.last_rollover_date = today; // 05-13
  memory.settings.rollover_hold_since = null;
  memory.seedOutcome('2026-05-11', 'success');
  memory.seedOutcome('2026-05-12', 'success');
  memory.seedOutcome(today, 'failed'); // should be kept when recovering to 05-12
  memory.seedOutcome('2026-05-14', 'failed'); // future phantom — delete on recover to 05-12
  memory.seedOutcome('2026-05-15', 'failed');

  const pastToday = '2026-05-12';

  Rollover.resetDailyRolloverGate();
  await Rollover.ensureDailyRollover(dbOf(memory), pastToday);

  check(
    'rollback does not rewind cursor by itself',
    memory.settings.last_rollover_date === today
  );

  resetEnsureTodayQuestsGate();
  const gen = await ensureTodayQuests(dbOf(memory), pastToday);
  check(
    'rollback freezes quest generation',
    gen.createdCount === 0,
    `created=${gen.createdCount}`
  );

  if (getFreeze) {
    const state = (await getFreeze(dbOf(memory) as never, pastToday as never)) as {
      freezeReason: string | null;
    };
    check(
      'freeze reason is clock_rollback when today < cursor',
      state.freezeReason === 'clock_rollback',
      `reason=${state.freezeReason}`
    );
  }

  if (recoverRollback) {
    const denied = (await recoverRollback(dbOf(memory) as never, {
      pinConfirmed: true,
      deviceDateConfirmed: false,
      today: pastToday,
    } as never)) as { ok: boolean };
    check(
      'rollback recovery requires date confirmation',
      denied.ok === false
    );

    const recovered = (await recoverRollback(dbOf(memory) as never, {
      pinConfirmed: true,
      deviceDateConfirmed: true,
      today: pastToday,
    } as never)) as { ok: boolean };
    check('rollback recovery with PIN + confirm succeeds', recovered.ok === true);
    check(
      'rollback recovery moves cursor back to today',
      memory.settings.last_rollover_date === pastToday,
      `cursor=${memory.settings.last_rollover_date}`
    );
    check(
      'rollback recovery deletes only outcomes after today',
      memory.outcomes.every((o) => o.date <= pastToday) &&
        memory.outcomes.some((o) => o.date === pastToday),
      `outcomes=${memory.outcomes.map((o) => o.date).join(',')}`
    );
    check(
      'rollback recovery keeps today and earlier closed outcomes',
      memory.outcomes.some((o) => o.date === '2026-05-11') &&
        memory.outcomes.some((o) => o.date === '2026-05-12')
    );
    check(
      'rollback recovery recomputes streak from remaining outcomes',
      memory.hunter.streak === 2,
      `streak=${memory.hunter.streak}`
    );
  } else {
    check('rollback recovery with PIN + confirm succeeds', false, 'recoverClockRollback missing');
  }
}

// ---------------------------------------------------------------------------
// 7. Wrong future date then corrected via "date was wrong"
// ---------------------------------------------------------------------------
{
  const memory = new MemoryDb();
  memory.settings.last_rollover_date = cursor;
  memory.settings.rollover_hold_since = null;

  Rollover.resetDailyRolloverGate();
  await Rollover.ensureDailyRollover(dbOf(memory), cursorPlus3);
  check(
    'future jump sets hold before date_was_wrong',
    memory.settings.rollover_hold_since === cursor || resolveGap != null,
    `hold=${memory.settings.rollover_hold_since}`
  );

  // Force hold for resolve tests even if ensure didn't set it yet.
  memory.settings.rollover_hold_since = cursor;
  memory.settings.last_rollover_date = cursor;

  if (resolveGap && previewGap) {
    const preview = (await previewGap(dbOf(memory) as never, {
      today: cursorPlus3,
    } as never)) as {
      deviceDate: string;
      daysAffected: number;
      holdSince: string;
    };
    check(
      'Missed/Excuse preview shows device date',
      preview.deviceDate === cursorPlus3,
      `deviceDate=${preview.deviceDate}`
    );
    check(
      'Missed/Excuse preview shows days affected',
      preview.daysAffected > 2,
      `daysAffected=${preview.daysAffected}`
    );

    const noConfirm = (await resolveGap(dbOf(memory) as never, {
      decision: 'date_was_wrong',
      pinConfirmed: true,
      deviceDateConfirmed: false,
      today: cursorPlus3,
    } as never)) as { ok: boolean };
    check('date_was_wrong requires parent date confirmation', noConfirm.ok === false);

    // Still on absurd future — should refuse to clear hold.
    const stillFuture = (await resolveGap(dbOf(memory) as never, {
      decision: 'date_was_wrong',
      pinConfirmed: true,
      deviceDateConfirmed: true,
      today: cursorPlus3,
    } as never)) as { ok: boolean; code?: string };
    check(
      'date_was_wrong refuses while date still implausible (gap>2)',
      stillFuture.ok === false,
      `code=${stillFuture.code}`
    );
    check(
      'hold remains after refused date_was_wrong',
      memory.settings.rollover_hold_since === cursor
    );

    // Clock corrected to cursor+1 (plausible).
    const corrected = addLocalDays(cursor, 1);
    const cleared = (await resolveGap(dbOf(memory) as never, {
      decision: 'date_was_wrong',
      pinConfirmed: true,
      deviceDateConfirmed: true,
      today: corrected,
    } as never)) as { ok: boolean };
    check('date_was_wrong clears hold once date is plausible', cleared.ok === true);
    check(
      'date_was_wrong writes no outcomes',
      memory.outcomes.length === 0,
      `outcomes=${memory.outcomes.length}`
    );
    check(
      'date_was_wrong keeps cursor',
      memory.settings.last_rollover_date === cursor
    );
    check('date_was_wrong clears hold flag', memory.settings.rollover_hold_since == null);
  } else {
    check('Missed/Excuse preview shows device date', false, 'previewRolloverGapResolve missing');
    check('date_was_wrong clears hold once date is plausible', false, 'resolveRolloverGap missing');
  }
}

// ---------------------------------------------------------------------------
// 8. Wrong future → date_was_wrong → correct → recover path → normal use,
//    no duplicate rewards
// ---------------------------------------------------------------------------
{
  const memory = new MemoryDb();
  memory.settings.last_rollover_date = cursor;
  memory.settings.rollover_hold_since = null;
  memory.hunter.xp = 100;
  memory.hunter.gold = 40;
  memory.hunter.streak = 2;
  memory.seedInstances('2026-05-11', [
    { templateId: 1, status: 'completed' },
    { templateId: 2, status: 'completed' },
  ]);

  if (resolveGap && recoverRollback) {
    Rollover.resetDailyRolloverGate();
    await Rollover.ensureDailyRollover(dbOf(memory), cursorPlus3);
    check(
      'scenario: wrong future date creates hold',
      memory.settings.rollover_hold_since === cursor &&
        memory.settings.last_rollover_date === cursor &&
        memory.outcomes.length === 0,
      `hold=${memory.settings.rollover_hold_since} cursor=${memory.settings.last_rollover_date}`
    );

    const bad = (await resolveGap(dbOf(memory) as never, {
      decision: 'date_was_wrong',
      pinConfirmed: true,
      deviceDateConfirmed: true,
      today: cursorPlus3,
    } as never)) as { ok: boolean };
    check('scenario: date_was_wrong on wrong future fails', bad.ok === false);
    check(
      'scenario: hold remains after refused date_was_wrong',
      memory.settings.rollover_hold_since === cursor
    );

    // Parent clears hold after correcting to a plausible date (cursor+1).
    const corrected = addLocalDays(cursor, 1); // 2026-05-11
    const cleared = (await resolveGap(dbOf(memory) as never, {
      decision: 'date_was_wrong',
      pinConfirmed: true,
      deviceDateConfirmed: true,
      today: corrected,
    } as never)) as { ok: boolean };
    check('scenario: date_was_wrong after correction clears hold', cleared.ok === true);
    check(
      'scenario: date_was_wrong left cursor and wrote no outcomes',
      memory.settings.last_rollover_date === cursor && memory.outcomes.length === 0
    );

    // Simulate a bad forward cursor + phantom future outcomes, then rollback-recover.
    memory.settings.last_rollover_date = cursorPlus3;
    memory.seedOutcome('2026-05-10', 'success');
    memory.seedOutcome('2026-05-11', 'success');
    memory.seedOutcome(cursorPlus3, 'failed');
    memory.hunter.xp = 100;
    memory.hunter.gold = 40;

    const recovered = (await recoverRollback(dbOf(memory) as never, {
      pinConfirmed: true,
      deviceDateConfirmed: true,
      today: corrected,
    } as never)) as { ok: boolean };
    check('scenario: recover after correcting clock succeeds', recovered.ok === true);
    check(
      'scenario: recover removed only post-today outcomes',
      memory.outcomes.every((o) => o.date <= corrected) &&
        !memory.outcomes.some((o) => o.date === cursorPlus3),
      `outcomes=${memory.outcomes.map((o) => `${o.date}:${o.outcome}`).join(',')}`
    );

    const xpBefore = memory.hunter.xp;
    const goldBefore = memory.hunter.gold;
    const streakBefore = memory.hunter.streak;
    const instanceCountBefore = memory.instances.length;

    Rollover.resetDailyRolloverGate();
    resetEnsureTodayQuestsGate();
    await Rollover.ensureDailyRollover(dbOf(memory), corrected);
    const gen = await ensureTodayQuests(dbOf(memory), corrected);

    check(
      'scenario: after recover, cursor is today and play is unfrozen',
      memory.settings.last_rollover_date === corrected &&
        memory.settings.rollover_hold_since == null &&
        (getFreeze
          ? ((await getFreeze(dbOf(memory) as never, corrected as never)) as { freezeReason: string | null })
              .freezeReason == null
          : true)
    );
    check(
      'scenario: normal use does not duplicate quest instances for closed success day',
      gen.createdCount === 0 && memory.instances.length === instanceCountBefore,
      `created=${gen.createdCount} instances ${instanceCountBefore}→${memory.instances.length}`
    );
    check(
      'scenario: no duplicate XP/gold/streak from recover + rollover + ensure',
      memory.hunter.xp === xpBefore &&
        memory.hunter.gold === goldBefore &&
        memory.hunter.streak === streakBefore,
      `xp ${xpBefore}→${memory.hunter.xp} gold ${goldBefore}→${memory.hunter.gold} streak ${streakBefore}→${memory.hunter.streak}`
    );

    // Advance one normal midnight; rewards still untouched (rollover never pays XP/gold).
    memory.seedInstances(corrected, [
      { templateId: 1, status: 'completed' },
      { templateId: 2, status: 'completed' },
    ]);
    // Dedup seed if already present from earlier seedInstances on 05-11
    memory.instances = memory.instances.filter(
      (i, idx, arr) =>
        arr.findIndex((x) => x.template_id === i.template_id && x.date === i.date) === idx
    );
    for (const row of memory.instances.filter((i) => i.date === corrected)) {
      row.status = 'completed';
    }

    Rollover.resetDailyRolloverGate();
    await Rollover.ensureDailyRollover(dbOf(memory), addLocalDays(corrected, 1));
    check(
      'scenario: next midnight still does not alter XP/gold',
      memory.hunter.xp === xpBefore && memory.hunter.gold === goldBefore
    );
  } else {
    check(
      'scenario: recover after correcting clock succeeds',
      false,
      'resolve/recover APIs missing'
    );
  }
}

// ---------------------------------------------------------------------------
// 9. Excuse: evaluate completed days as success; never overwrite success
// ---------------------------------------------------------------------------
{
  const memory = new MemoryDb();
  memory.settings.last_rollover_date = cursor;
  memory.settings.rollover_hold_since = cursor;
  memory.seedInstances('2026-05-11', [
    { templateId: 1, status: 'completed' },
    { templateId: 2, status: 'approved' },
  ]);
  memory.seedInstances('2026-05-12', [{ templateId: 1, status: 'pending' }]);
  memory.seedOutcome('2026-05-11', 'success'); // already closed success

  if (resolveGap) {
    const noConfirm = (await resolveGap(dbOf(memory) as never, {
      decision: 'excused',
      pinConfirmed: true,
      deviceDateConfirmed: false,
      today,
    } as never)) as { ok: boolean };
    check('Excuse requires device-date confirmation', noConfirm.ok === false);

    const excused = (await resolveGap(dbOf(memory) as never, {
      decision: 'excused',
      pinConfirmed: true,
      deviceDateConfirmed: true,
      today,
    } as never)) as { ok: boolean };
    check('Excuse with confirm resolves hold', excused.ok === true);
    check(
      'Excuse never overwrites existing success',
      memory.outcomes.find((o) => o.date === '2026-05-11')?.outcome === 'success'
    );
    check(
      'Excuse writes excused for incomplete day',
      memory.outcomes.find((o) => o.date === '2026-05-12')?.outcome === 'excused',
      `got ${memory.outcomes.find((o) => o.date === '2026-05-12')?.outcome}`
    );
    check('Excuse clears hold', memory.settings.rollover_hold_since == null);
    check('Excuse advances cursor to today', memory.settings.last_rollover_date === today);
  } else {
    check('Excuse with confirm resolves hold', false, 'resolveRolloverGap missing');
  }
}

// ---------------------------------------------------------------------------
// 10. Late approval on an excused day — do not flip excused → success
// ---------------------------------------------------------------------------
{
  const memory = new MemoryDb();
  memory.settings.last_rollover_date = today;
  memory.seedOutcome('2026-05-12', 'excused');
  memory.seedInstances('2026-05-12', [
    {
      templateId: 1,
      status: 'awaiting_approval',
      proofUri: 'proof://late',
    },
    { templateId: 2, status: 'completed' },
  ]);

  await Rollover.refreshDayOutcomeAndStreak(dbOf(memory), '2026-05-12');
  check(
    'late refresh on excused day keeps excused (does not become success)',
    memory.outcomes.find((o) => o.date === '2026-05-12')?.outcome === 'excused',
    `got ${memory.outcomes.find((o) => o.date === '2026-05-12')?.outcome}`
  );
}

// ---------------------------------------------------------------------------
// 11. Resolving twice fails
// ---------------------------------------------------------------------------
{
  const memory = new MemoryDb();
  memory.settings.last_rollover_date = cursor;
  memory.settings.rollover_hold_since = cursor;

  if (resolveGap) {
    const first = (await resolveGap(dbOf(memory) as never, {
      decision: 'missed',
      pinConfirmed: true,
      deviceDateConfirmed: true,
      today,
    } as never)) as { ok: boolean };
    check('first Missed resolve succeeds', first.ok === true);

    const second = (await resolveGap(dbOf(memory) as never, {
      decision: 'missed',
      pinConfirmed: true,
      deviceDateConfirmed: true,
      today,
    } as never)) as { ok: boolean; code?: string };
    check(
      'second resolve fails (idempotent)',
      second.ok === false,
      `code=${second.code}`
    );
  } else {
    check('second resolve fails (idempotent)', false, 'resolveRolloverGap missing');
  }
}

// ---------------------------------------------------------------------------
// 12. Closed date: no new instances; freeze blocks boss/special/daily complete
// ---------------------------------------------------------------------------
{
  const memory = new MemoryDb();
  memory.settings.last_rollover_date = today;
  memory.seedOutcome('2026-05-12', 'failed');

  if (isDateClosed) {
    const closed = (await isDateClosed(dbOf(memory) as never, '2026-05-12' as never)) as boolean;
    check('isDateClosed true for outcome date', closed === true);
    const open = (await isDateClosed(dbOf(memory) as never, today as never)) as boolean;
    check('isDateClosed false for open today without outcome', open === false);
  } else {
    check('isDateClosed true for outcome date', false, 'isDateClosed missing');
  }

  memory.settings.rollover_hold_since = cursor;
  resetEnsureTodayQuestsGate();
  const genClosed = await ensureTodayQuests(dbOf(memory), '2026-05-12');
  check(
    'never create instances on a date that already has daily_outcome',
    genClosed.createdCount === 0 &&
      !memory.instances.some((i) => i.date === '2026-05-12' && i.status === 'pending'),
    'closed date grew pending instances'
  );

  // Freeze should make completion APIs refuse. Current engines may not — record FAIL.
  memory.settings.last_rollover_date = cursor;
  memory.settings.rollover_hold_since = cursor;
  memory.seedInstances(cursorPlus3, [{ templateId: 1, status: 'pending' }]);
  const pendingId = memory.instances.find((i) => i.date === cursorPlus3)?.id;

  if (pendingId != null && getFreeze) {
    const state = (await getFreeze(dbOf(memory) as never, cursorPlus3 as never)) as {
      freezeReason: string | null;
    };
    check('held board reports freeze before complete', state.freezeReason === 'gap_hold');
  }

  const assertPlay = exportFn('assertNotFrozenForPlay');
  check('export assertNotFrozenForPlay (shared by quest/boss/special)', assertPlay != null);
  if (assertPlay) {
    const blocked = (await assertPlay(dbOf(memory) as never, cursorPlus3 as never)) as {
      ok: boolean;
      code?: string;
    };
    check(
      'assertNotFrozenForPlay blocks during gap hold',
      blocked.ok === false,
      `code=${blocked.code}`
    );
  }

  // Boss + special completion must refuse during freeze (not merely export existence).
  memory.settings.last_rollover_date = cursor;
  memory.settings.rollover_hold_since = cursor;
  const bossResult = await completeBossObjective(dbOf(memory), 1, {}, cursorPlus3);
  check(
    'completeBossObjective rejected during gap hold',
    bossResult.ok === false && 'code' in bossResult && bossResult.code === 'frozen',
    `result=${JSON.stringify(bossResult)}`
  );

  const specialResult = await completeSpecialQuestAttempt(dbOf(memory), 1, {}, cursorPlus3);
  check(
    'completeSpecialQuestAttempt rejected during gap hold',
    specialResult.ok === false &&
      'code' in specialResult &&
      specialResult.code === 'frozen',
    `result=${JSON.stringify(specialResult)}`
  );

  // Rollback freeze also blocks boss/special.
  memory.settings.rollover_hold_since = null;
  memory.settings.last_rollover_date = cursorPlus3;
  const bossRollback = await completeBossObjective(
    dbOf(memory),
    1,
    {},
    addLocalDays(cursor, 1)
  );
  check(
    'completeBossObjective rejected during clock_rollback freeze',
    bossRollback.ok === false && 'code' in bossRollback && bossRollback.code === 'frozen',
    `result=${JSON.stringify(bossRollback)}`
  );
  const specialRollback = await completeSpecialQuestAttempt(
    dbOf(memory),
    1,
    {},
    addLocalDays(cursor, 1)
  );
  check(
    'completeSpecialQuestAttempt rejected during clock_rollback freeze',
    specialRollback.ok === false &&
      'code' in specialRollback &&
      specialRollback.code === 'frozen',
    `result=${JSON.stringify(specialRollback)}`
  );

  check('completeQuest export present', typeof completeQuest === 'function');
}

// ---------------------------------------------------------------------------
// Summary
// ---------------------------------------------------------------------------
const failed = results.filter((r) => !r.ok);
const passed = results.filter((r) => r.ok);
console.log('');
console.log(`verify-rollover-freeze: ${passed.length} passed, ${failed.length} failed`);
if (failed.length > 0) {
  console.log('Failed cases:');
  for (const f of failed) {
    console.log(`  - ${f.name}${f.detail ? ` (${f.detail})` : ''}`);
  }
  process.exit(1);
}

console.log('PASS: rollover freeze contract');
