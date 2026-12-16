/**
 * Phase 2 daily rollover / streak / shield verification.
 * Run: bun scripts/verify-daily-rollover.ts
 */
import {
  computeStreakFromOutcomes,
  datesToProcessForRollover,
  evaluateDayOutcome,
} from '../src/game/daily-outcome';
import {
  applyShieldToFailedDate,
  ensureDailyRollover,
  getRestDaySetting,
  normalizeRestDay,
  refreshDayOutcomeAndStreak,
  resetDailyRolloverGate,
  resolveRolloverGap,
  setRestDaySetting,
} from '../src/game/daily-rollover-engine';
import { ensureTodayQuests, resetEnsureTodayQuestsGate } from '../src/db/ensure-today-quests';
import {
  addLocalDays,
  getLocalIsoWeekday,
  getPreviousLocalDate,
} from '../src/utils/local-date';

function assert(condition: boolean, message: string): void {
  if (!condition) {
    console.error(`FAIL: ${message}`);
    process.exit(1);
  }
}

type Settings = {
  rest_day: number;
  last_rollover_date: string | null;
  rollover_hold_since: string | null;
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

class MemoryDb {
  settings: Settings & { daily_caps: string } = {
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
    streak: 0,
    longest_streak: 0,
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
      const row = this.outcomes.find((o) => o.date === date);
      return (row as T) ?? null;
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

    if (sql.includes('FROM quest_instance WHERE date = ?') && sql.includes('template_id, status')) {
      const date = String(params[0]);
      return this.instances
        .filter((i) => i.date === date)
        .map((i) => ({ template_id: i.template_id, status: i.status })) as T[];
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

    throw new Error(`Unsupported getAllAsync: ${sql}`);
  }

  async runAsync(source: string, ...params: unknown[]) {
    const sql = source.replace(/\s+/g, ' ').trim();

    if (sql.startsWith('UPDATE settings SET last_rollover_date = ?, rest_day = ?, rollover_hold_since = NULL')) {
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

    if (sql.startsWith('UPDATE settings SET rollover_hold_since = NULL')) {
      this.settings.rollover_hold_since = null;
      return { changes: 1, lastInsertRowId: 0 };
    }

    if (sql.startsWith('UPDATE settings SET rollover_hold_since = ?')) {
      this.settings.rollover_hold_since = params[0] == null ? null : String(params[0]);
      return { changes: 1, lastInsertRowId: 0 };
    }

    if (sql.startsWith('DELETE FROM daily_outcome WHERE date > ?')) {
      const after = String(params[0]);
      const before = this.outcomes.length;
      this.outcomes = this.outcomes.filter((o) => o.date <= after);
      return { changes: before - this.outcomes.length, lastInsertRowId: 0 };
    }

    if (sql.startsWith('UPDATE settings SET last_rollover_date = ?')) {
      this.settings.last_rollover_date = String(params[0]);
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
        if (existing.outcome === 'success') {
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

    if (sql.startsWith('UPDATE hunter SET streak = ?, longest_streak = ?')) {
      this.hunter.streak = Number(params[0]);
      this.hunter.longest_streak = Number(params[1]);
      return { changes: 1, lastInsertRowId: 0 };
    }

    if (sql.startsWith('UPDATE hunter SET shields = shields - 1')) {
      if (this.hunter.shields <= 0) return { changes: 0, lastInsertRowId: 0 };
      this.hunter.shields -= 1;
      return { changes: 1, lastInsertRowId: 0 };
    }

    if (sql.startsWith('UPDATE daily_outcome SET shield_applied = 1')) {
      const date = String(params[1]);
      const row = this.outcomes.find(
        (o) => o.date === date && o.outcome === 'failed' && o.shield_applied === 0
      );
      if (!row) return { changes: 0, lastInsertRowId: 0 };
      row.shield_applied = 1;
      row.updated_at = String(params[0]);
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
        completed_at: row.status === 'completed' || row.status === 'approved' ? `${date}T12:00:00.000Z` : null,
      });
    }
  }
}

function dbOf(memory: MemoryDb) {
  return memory as unknown as Parameters<typeof ensureDailyRollover>[0];
}

// --- Pure helpers ---
assert(normalizeRestDay(0) === 7, 'legacy rest_day 0 → Sunday');
assert(normalizeRestDay(7) === 7, 'Sunday stays 7');
assert(normalizeRestDay(1) === 1, 'Monday stays 1');
assert(normalizeRestDay(99) === 7, 'invalid rest day → Sunday');

assert(evaluateDayOutcome({ isRestDay: true, statuses: [] }) === 'rest', 'rest day neutral');
assert(evaluateDayOutcome({ isRestDay: false, statuses: [] }) === 'failed', 'empty active day failed');
assert(
  evaluateDayOutcome({ isRestDay: false, statuses: ['completed', 'approved'] }) === 'success',
  'all done = success'
);
assert(
  evaluateDayOutcome({
    isRestDay: false,
    statuses: ['completed', 'awaiting_approval'],
  }) === 'failed',
  'awaiting prevents success'
);
assert(
  evaluateDayOutcome({ isRestDay: false, statuses: ['completed', 'missed'] }) === 'failed',
  'missed prevents success'
);

assert(
  datesToProcessForRollover('2026-05-10', '2026-05-10').length === 0,
  'same-day cursor processes nothing'
);
assert(
  datesToProcessForRollover('2026-05-10', '2026-05-11').join(',') === '2026-05-10',
  'next day closes previous cursor day'
);
assert(
  datesToProcessForRollover('2026-05-10', '2026-05-13').join(',') ===
    '2026-05-10,2026-05-11,2026-05-12',
  'multi-day catch-up chronological'
);

const streakSample = computeStreakFromOutcomes([
  { date: '2026-05-01', outcome: 'success', shieldApplied: false },
  { date: '2026-05-02', outcome: 'rest', shieldApplied: false },
  { date: '2026-05-03', outcome: 'success', shieldApplied: false },
  { date: '2026-05-04', outcome: 'failed', shieldApplied: true },
  { date: '2026-05-05', outcome: 'success', shieldApplied: false },
]);
assert(streakSample.streak === 3, `bridged streak expected 3 got ${streakSample.streak}`);
assert(streakSample.longest === 3, `longest bridged expected 3 got ${streakSample.longest}`);

const broken = computeStreakFromOutcomes([
  { date: '2026-05-01', outcome: 'success', shieldApplied: false },
  { date: '2026-05-02', outcome: 'failed', shieldApplied: false },
  { date: '2026-05-03', outcome: 'success', shieldApplied: false },
]);
assert(broken.streak === 1, 'unprotected fail resets current streak');
assert(broken.longest === 1, 'longest after break is 1');

// Pick a Wednesday as "today" so Sunday rest tests are stable.
// 2026-05-13 is Wednesday (ISO 3).
const today = '2026-05-13';
const yesterday = getPreviousLocalDate(today);
assert(getLocalIsoWeekday(today) === 3, 'fixture today is Wednesday');

// --- 1. First-time init does not penalize the past ---
{
  const memory = new MemoryDb();
  memory.settings.rest_day = 0; // legacy
  memory.seedInstances(addLocalDays(today, -3), [
    { templateId: 1, status: 'pending' },
  ]);
  const xpBefore = memory.hunter.xp;
  const goldBefore = memory.hunter.gold;
  const levelBefore = memory.hunter.level;

  resetDailyRolloverGate();
  const init = await ensureDailyRollover(dbOf(memory), today);
  assert(init.initialized === true, 'first run initializes');
  assert(init.processedDates.length === 0, 'first run processes no history');
  assert(memory.settings.last_rollover_date === today, 'cursor set to today');
  assert(memory.settings.rest_day === 7, 'legacy rest_day normalized on init');
  assert(memory.outcomes.length === 0, 'no retroactive outcomes');
  assert(
    memory.instances.every((i) => i.status === 'pending'),
    'pre-feature pending untouched'
  );
  assert(memory.hunter.xp === xpBefore, 'xp untouched on init');
  assert(memory.hunter.gold === goldBefore, 'gold untouched on init');
  assert(memory.hunter.level === levelBefore, 'level untouched on init');
}

// --- 2–8, 13, 15–17: success / fail / rest / missing / multi / pending / awaiting / idempotent ---
// Gap > 2 holds; parent Missed resolve closes the same dates the old auto path did.
{
  const memory = new MemoryDb();
  memory.settings.rest_day = 7; // Sunday
  memory.settings.last_rollover_date = '2026-05-10'; // Sunday
  // 05-10 Sunday rest (cursor day will be processed when advancing)
  // 05-11 Mon success
  memory.seedInstances('2026-05-11', [
    { templateId: 1, status: 'completed' },
    { templateId: 2, status: 'approved' },
  ]);
  // 05-12 Tue pending → missed (failed)
  memory.seedInstances('2026-05-12', [
    { templateId: 1, status: 'pending' },
    {
      templateId: 2,
      status: 'awaiting_approval',
      proofUri: 'proof://keep-me',
    },
  ]);
  // 05-11..12 also: no instances on a gap if we started earlier — include 05-09 missing by expanding cursor
  memory.settings.last_rollover_date = '2026-05-09';
  // 05-09 Sat missing → failed
  // 05-10 Sun rest
  memory.hunter.longest_streak = 5;

  const xpBefore = memory.hunter.xp;
  const goldBefore = memory.hunter.gold;

  resetDailyRolloverGate();
  const held = await ensureDailyRollover(dbOf(memory), today);
  assert(held.processedDates.length === 0, 'gap > 2 holds instead of auto-processing');
  assert(memory.settings.rollover_hold_since === '2026-05-09', 'hold persisted at cursor');
  assert(memory.settings.last_rollover_date === '2026-05-09', 'cursor unchanged while held');

  const resolved = await resolveRolloverGap(dbOf(memory), {
    decision: 'missed',
    pinConfirmed: true,
    deviceDateConfirmed: true,
    today,
  });
  assert(resolved.ok === true, 'parent Missed resolve succeeds');
  assert(
    resolved.ok &&
      resolved.processedDates.join(',') === '2026-05-09,2026-05-10,2026-05-11,2026-05-12',
    `processed chronological got ${resolved.ok ? resolved.processedDates.join(',') : ''}`
  );

  const byDate = Object.fromEntries(memory.outcomes.map((o) => [o.date, o]));
  assert(byDate['2026-05-09']?.outcome === 'failed', 'missing active day failed');
  assert(byDate['2026-05-10']?.outcome === 'rest', 'Sunday rest neutral');
  assert(byDate['2026-05-11']?.outcome === 'success', 'successful day');
  assert(byDate['2026-05-12']?.outcome === 'failed', 'awaiting keeps day failed');

  const tue = memory.instances.filter((i) => i.date === '2026-05-12');
  assert(
    tue.find((i) => i.template_id === 1)?.status === 'missed',
    'pending became missed'
  );
  const awaiting = tue.find((i) => i.template_id === 2);
  assert(awaiting?.status === 'awaiting_approval', 'awaiting status preserved');
  assert(awaiting?.proof_uri === 'proof://keep-me', 'proof preserved');

  assert(memory.hunter.streak === 0, 'ends on failed day → streak 0');
  assert(memory.hunter.longest_streak === 5, 'longest never decreases from seed 5');
  assert(memory.hunter.xp === xpBefore && memory.hunter.gold === goldBefore, 'rewards untouched');

  // Idempotent re-run
  const pendingBefore = memory.instances.filter((i) => i.status === 'missed').length;
  resetDailyRolloverGate();
  const again = await ensureDailyRollover(dbOf(memory), today);
  assert(again.processedDates.length === 0, 're-run processes no new dates');
  assert(
    memory.instances.filter((i) => i.status === 'missed').length === pendingBefore,
    're-run does not remiss'
  );
  assert(memory.outcomes.length === 4, 'no duplicate outcomes');
}

// --- Rest day does not reset/increment (isolated) ---
{
  const memory = new MemoryDb();
  memory.settings.rest_day = 7;
  memory.settings.last_rollover_date = '2026-05-10';
  memory.seedInstances('2026-05-10', [{ templateId: 1, status: 'pending' }]);
  // Pre-seed a success outcome before rest so streak can bridge
  memory.outcomes.push({
    date: '2026-05-09',
    outcome: 'success',
    shield_applied: 0,
    updated_at: 'x',
  });
  memory.hunter.streak = 1;
  memory.hunter.longest_streak = 1;

  resetDailyRolloverGate();
  // today = 05-11 → process 05-10 only
  await ensureDailyRollover(dbOf(memory), '2026-05-11');
  assert(
    memory.outcomes.find((o) => o.date === '2026-05-10')?.outcome === 'rest',
    'rest outcome'
  );
  assert(
    memory.instances.find((i) => i.date === '2026-05-10')?.status === 'pending',
    'rest day does not auto-miss pending'
  );
  assert(memory.hunter.streak === 1, 'rest does not reset streak');
}

// --- Successful day increments ---
{
  const memory = new MemoryDb();
  memory.settings.last_rollover_date = '2026-05-12';
  memory.seedInstances('2026-05-12', [
    { templateId: 1, status: 'completed' },
    { templateId: 2, status: 'completed' },
  ]);
  resetDailyRolloverGate();
  await ensureDailyRollover(dbOf(memory), '2026-05-13');
  assert(memory.hunter.streak === 1, 'one success → streak 1');
  assert(memory.hunter.longest_streak === 1, 'longest becomes 1');
}

// --- 9. Late approval updates history + streak ---
{
  const memory = new MemoryDb();
  memory.settings.last_rollover_date = '2026-05-12';
  memory.seedInstances('2026-05-12', [
    { templateId: 1, status: 'completed' },
    { templateId: 2, status: 'awaiting_approval', proofUri: 'proof://late' },
  ]);
  resetDailyRolloverGate();
  await ensureDailyRollover(dbOf(memory), '2026-05-13');
  assert(memory.hunter.streak === 0, 'pre-approval streak 0');

  const awaiting = memory.instances.find((i) => i.template_id === 2)!;
  awaiting.status = 'approved';
  awaiting.completed_at = '2026-05-13T10:00:00.000Z';
  await refreshDayOutcomeAndStreak(dbOf(memory), '2026-05-12');
  assert(
    memory.outcomes.find((o) => o.date === '2026-05-12')?.outcome === 'success',
    'late approval flips day to success'
  );
  assert(memory.hunter.streak === 1, 'streak recalculated after late approval');
  assert(
    memory.instances.find((i) => i.template_id === 2)?.proof_uri === 'proof://late',
    'proof still present after late approval path'
  );
}

// --- 10–12. Shields ---
{
  const memory = new MemoryDb();
  memory.settings.last_rollover_date = today;
  memory.outcomes.push({
    date: yesterday,
    outcome: 'failed',
    shield_applied: 0,
    updated_at: 'x',
  });
  memory.outcomes.push({
    date: addLocalDays(yesterday, -1),
    outcome: 'success',
    shield_applied: 0,
    updated_at: 'x',
  });
  memory.hunter.shields = 1;
  memory.hunter.streak = 0;
  memory.hunter.longest_streak = 1;

  const applied = await applyShieldToFailedDate(dbOf(memory), yesterday);
  assert(applied.ok === true, 'shield applied');
  if (applied.ok) {
    assert(applied.shieldsRemaining === 0, 'shield decremented once');
    assert(applied.streak === 1, 'shield bridges to prior success');
  }
  assert(
    memory.outcomes.find((o) => o.date === yesterday)?.shield_applied === 1,
    'shield flag set'
  );

  const dup = await applyShieldToFailedDate(dbOf(memory), yesterday);
  assert(dup.ok === false && dup.code === 'shield_already_applied', 'no double shield');

  const zero = await applyShieldToFailedDate(dbOf(memory), addLocalDays(yesterday, -2));
  // missing outcome
  assert(zero.ok === false, 'cannot shield unknown date');

  memory.outcomes.push({
    date: addLocalDays(yesterday, -3),
    outcome: 'failed',
    shield_applied: 0,
    updated_at: 'x',
  });
  memory.hunter.shields = 0;
  const none = await applyShieldToFailedDate(dbOf(memory), addLocalDays(yesterday, -3));
  assert(none.ok === false && none.code === 'no_shields', 'no shields when balance 0');
  assert(memory.hunter.shields === 0, 'shields never negative');
}

// --- 14. Concurrent rollover calls ---
{
  const memory = new MemoryDb();
  memory.settings.last_rollover_date = '2026-05-12';
  memory.seedInstances('2026-05-12', [{ templateId: 1, status: 'completed' }]);
  resetDailyRolloverGate();
  const [a, b] = await Promise.all([
    ensureDailyRollover(dbOf(memory), today),
    ensureDailyRollover(dbOf(memory), today),
  ]);
  assert(a.processedDates.length === 1, 'primary processed once');
  assert(b.processedDates.length === 1, 'shared inflight result');
  assert(memory.outcomes.filter((o) => o.date === '2026-05-12').length === 1, 'one outcome row');
}

// --- 16. Rest days do not generate quests ---
{
  const memory = new MemoryDb();
  memory.settings.rest_day = 3; // Wednesday
  await setRestDaySetting(dbOf(memory), 3);
  assert((await getRestDaySetting(dbOf(memory))) === 3, 'rest day persisted');

  resetEnsureTodayQuestsGate();
  const gen = await ensureTodayQuests(dbOf(memory), today); // Wednesday
  assert(gen.createdCount === 0, 'no quests on rest day');
  assert(memory.instances.filter((i) => i.date === today).length === 0, 'no rows inserted');

  resetEnsureTodayQuestsGate();
  const thursday = addLocalDays(today, 1);
  const gen2 = await ensureTodayQuests(dbOf(memory), thursday);
  assert(gen2.createdCount === 2, 'quests generate on non-rest day');
}

// --- Audit: rest-day change must not corrupt historical outcomes ---
{
  const memory = new MemoryDb();
  memory.settings.rest_day = 7;
  memory.settings.last_rollover_date = today;
  memory.outcomes.push(
    {
      date: '2026-05-10', // Sunday
      outcome: 'rest',
      shield_applied: 0,
      updated_at: 'x',
    },
    {
      date: '2026-05-11', // Monday — recorded as failed while active
      outcome: 'failed',
      shield_applied: 0,
      updated_at: 'x',
    }
  );
  memory.seedInstances('2026-05-11', [
    { templateId: 1, status: 'completed' },
    { templateId: 2, status: 'missed' },
  ]);

  // Parent moves rest day to Monday — must not rewrite Sunday rest or Monday failed
  // into the opposite classification on refresh.
  await setRestDaySetting(dbOf(memory), 1);
  await refreshDayOutcomeAndStreak(dbOf(memory), '2026-05-10');
  await refreshDayOutcomeAndStreak(dbOf(memory), '2026-05-11');

  assert(
    memory.outcomes.find((o) => o.date === '2026-05-10')?.outcome === 'rest',
    'historical rest day stays rest after rest_day change'
  );
  assert(
    memory.outcomes.find((o) => o.date === '2026-05-11')?.outcome === 'failed',
    'historical active failed day not converted to rest'
  );

  // Future Wednesday generation still uses the new Monday rest setting.
  resetEnsureTodayQuestsGate();
  const wed = await ensureTodayQuests(dbOf(memory), '2026-05-13');
  assert(wed.createdCount === 2, 'new rest day still allows Wednesday generation');
  resetEnsureTodayQuestsGate();
  const mon = await ensureTodayQuests(dbOf(memory), '2026-05-18'); // Monday
  assert(mon.createdCount === 0, 'future Mondays skip generation after rest_day change');
}

// --- Audit: timezone/clock rollback must not rewind the cursor ---
{
  const memory = new MemoryDb();
  memory.settings.last_rollover_date = '2026-05-13';
  memory.settings.rest_day = 7;
  resetDailyRolloverGate();
  const rolledBack = await ensureDailyRollover(dbOf(memory), '2026-05-11');
  assert(rolledBack.processedDates.length === 0, 'clock rollback processes nothing');
  assert(
    memory.settings.last_rollover_date === '2026-05-13',
    'cursor never moves backward on timezone/clock rollback'
  );
  assert(memory.outcomes.length === 0, 'rollback does not invent historical outcomes');
}

// --- Audit: shields reject non-failed dates ---
{
  const memory = new MemoryDb();
  memory.settings.last_rollover_date = today;
  memory.hunter.shields = 2;
  memory.outcomes.push(
    { date: '2026-05-01', outcome: 'success', shield_applied: 0, updated_at: 'x' },
    { date: '2026-05-02', outcome: 'rest', shield_applied: 0, updated_at: 'x' },
    { date: '2026-05-03', outcome: 'failed', shield_applied: 1, updated_at: 'x' }
  );

  const onSuccess = await applyShieldToFailedDate(dbOf(memory), '2026-05-01');
  assert(onSuccess.ok === false && onSuccess.code === 'date_not_failed', 'no shield on success');
  const onRest = await applyShieldToFailedDate(dbOf(memory), '2026-05-02');
  assert(onRest.ok === false && onRest.code === 'date_not_failed', 'no shield on rest');
  const onProtected = await applyShieldToFailedDate(dbOf(memory), '2026-05-03');
  assert(
    onProtected.ok === false && onProtected.code === 'shield_already_applied',
    'no second shield on protected fail'
  );
  assert(memory.hunter.shields === 2, 'rejected shield applies leave balance unchanged');
}

// --- Audit: historical late resolution vs missed lock ---
{
  const memory = new MemoryDb();
  memory.settings.last_rollover_date = today;
  memory.outcomes.push({
    date: yesterday,
    outcome: 'failed',
    shield_applied: 0,
    updated_at: 'x',
  });
  memory.seedInstances(yesterday, [
    { templateId: 1, status: 'completed' },
    { templateId: 2, status: 'pending', proofUri: 'proof://old' }, // post-reject state
    { templateId: 3, status: 'missed' },
  ]);

  // With a missed sibling, approving the reopened quest cannot make the day successful.
  memory.instances.find((i) => i.template_id === 2)!.status = 'approved';
  await refreshDayOutcomeAndStreak(dbOf(memory), yesterday);
  assert(
    memory.outcomes.find((o) => o.date === yesterday)?.outcome === 'failed',
    'missed sibling blocks success after late resolution'
  );

  // Without missed siblings, late full resolution can flip failed → success.
  memory.instances = memory.instances.filter((i) => i.template_id !== 3);
  memory.instances.find((i) => i.template_id === 1)!.status = 'completed';
  memory.instances.find((i) => i.template_id === 2)!.status = 'approved';
  await refreshDayOutcomeAndStreak(dbOf(memory), yesterday);
  assert(
    memory.outcomes.find((o) => o.date === yesterday)?.outcome === 'success',
    'late full resolution can flip failed → success when no missed remain'
  );
}

console.log('PASS: daily rollover, streak, shield, and rest-day checks');
