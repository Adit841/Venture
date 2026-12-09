/**
 * Verification for local-date helpers and idempotent daily quest generation.
 * Run: bun scripts/verify-daily-quests.ts
 * Uses a minimal in-memory SQLite-shaped adapter (no Expo / bun:sqlite types required).
 */
import {
  ensureTodayQuests,
  resetEnsureTodayQuestsGate,
  type EnsureTodayQuestsResult,
} from '../src/db/ensure-today-quests';
import {
  addLocalDays,
  compareLocalDates,
  getLocalDateString,
  getPreviousLocalDate,
  isSameLocalDate,
  parseLocalDateString,
} from '../src/utils/local-date';

function assert(condition: boolean, message: string): void {
  if (!condition) {
    console.error(`FAIL: ${message}`);
    process.exit(1);
  }
}

type Template = { id: number; title: string; active: number };
type Instance = {
  id: number;
  template_id: number;
  date: string;
  status: string;
  proof_uri: string | null;
  completed_at: string | null;
};

type TemplateExt = Template & {
  category: string;
  timer_seconds: number | null;
};

class MemoryDb {
  templates: TemplateExt[] = [];
  instances: Instance[] = [];
  /** Wednesday rest — fixtures use 2026-05-10/11 (Sun/Mon), so generation still runs. */
  restDay = 3;
  dailyCaps = JSON.stringify({
    maxPhysicalQuestsPerDay: 8,
    maxExerciseMinutesPerDay: 90,
  });
  private nextTemplateId = 1;
  private nextInstanceId = 1;

  seed(): void {
    this.insertTemplate('Pushups', 1, 'physical', null);
    this.insertTemplate('Walk', 1, 'physical', 600);
    this.insertTemplate('Read', 1, 'intelligence', 900);
    this.insertTemplate('Inactive Stretch', 0, 'physical', null);
  }

  insertTemplate(
    title: string,
    active: number,
    category: string = 'discipline',
    timerSeconds: number | null = null
  ): number {
    const id = this.nextTemplateId++;
    this.templates.push({ id, title, active, category, timer_seconds: timerSeconds });
    return id;
  }

  countForDate(date: string): number {
    return this.instances.filter((row) => row.date === date).length;
  }

  statusesForDate(date: string): { template_id: number; status: string }[] {
    return this.instances
      .filter((row) => row.date === date)
      .sort((a, b) => a.template_id - b.template_id)
      .map((row) => ({ template_id: row.template_id, status: row.status }));
  }

  async getFirstAsync<T>(source: string, ..._params: unknown[]): Promise<T | null> {
    const sql = source.replace(/\s+/g, ' ').trim();
    if (sql.includes('SELECT daily_caps FROM settings')) {
      return { daily_caps: this.dailyCaps } as T;
    }
    if (sql.includes('FROM settings')) {
      return {
        rest_day: this.restDay,
        last_rollover_date: null,
        daily_caps: this.dailyCaps,
      } as T;
    }
    throw new Error(`Unsupported getFirstAsync SQL: ${sql}`);
  }

  async getAllAsync<T>(source: string, ...params: unknown[]): Promise<T[]> {
    const sql = source.replace(/\s+/g, ' ').trim();

    if (sql.includes('FROM quest_template WHERE active = 1') && sql.includes('category')) {
      return this.templates
        .filter((row) => row.active === 1)
        .sort((a, b) => a.id - b.id)
        .map((row) => ({
          id: row.id,
          category: row.category,
          timer_seconds: row.timer_seconds,
        })) as T[];
    }

    if (sql.startsWith('SELECT id FROM quest_template WHERE active = 1')) {
      return this.templates
        .filter((row) => row.active === 1)
        .sort((a, b) => a.id - b.id)
        .map((row) => ({ id: row.id })) as T[];
    }

    if (
      sql.includes('FROM quest_instance qi') &&
      sql.includes('INNER JOIN quest_template') &&
      sql.includes('WHERE qi.date = ?')
    ) {
      const date = String(params[0]);
      return this.instances
        .filter((row) => row.date === date)
        .map((row) => {
          const template = this.templates.find((t) => t.id === row.template_id);
          return {
            template_id: row.template_id,
            status: row.status,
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

    if (sql.startsWith('SELECT template_id, status FROM quest_instance WHERE date = ?')) {
      const date = String(params[0]);
      return this.instances
        .filter((row) => row.date === date)
        .map((row) => ({ template_id: row.template_id, status: row.status })) as T[];
    }

    throw new Error(`Unsupported getAllAsync SQL: ${sql}`);
  }

  async runAsync(source: string, ...params: unknown[]) {
    const sql = source.replace(/\s+/g, ' ').trim();

    if (sql.startsWith('INSERT OR IGNORE INTO quest_instance')) {
      const templateId = Number(params[0]);
      const date = String(params[1]);
      const exists = this.instances.some(
        (row) => row.template_id === templateId && row.date === date
      );
      if (exists) {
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

    throw new Error(`Unsupported runAsync SQL: ${sql}`);
  }

  async withTransactionAsync(task: () => Promise<void>): Promise<void> {
    const snapshot = structuredClone(this.instances);
    try {
      await task();
    } catch (error) {
      this.instances = snapshot;
      throw error;
    }
  }
}

// --- Local date helpers ---
const fixed = new Date(2026, 2, 8, 23, 30, 0); // local Mar 8 23:30
assert(getLocalDateString(fixed) === '2026-03-08', 'local date ignores clock time');

const utcLooking = new Date(Date.UTC(2026, 2, 9, 2, 0, 0));
const localFromUtcLooking = getLocalDateString(utcLooking);
assert(
  localFromUtcLooking ===
    `${utcLooking.getFullYear()}-${String(utcLooking.getMonth() + 1).padStart(2, '0')}-${String(utcLooking.getDate()).padStart(2, '0')}`,
  'local formatting uses getFullYear/getMonth/getDate'
);

assert(getPreviousLocalDate('2026-03-01') === '2026-02-28', 'previous day across month');
assert(addLocalDays('2026-12-31', 1) === '2027-01-01', 'add day across year');
assert(compareLocalDates('2026-01-02', '2026-01-01') === 1, 'compare later');
assert(compareLocalDates('2026-01-01', '2026-01-01') === 0, 'compare equal');
assert(isSameLocalDate('2026-05-05', '2026-05-05'), 'same local date');
assert(parseLocalDateString('2026-07-04').getMonth() === 6, 'parse local month');

const lateLocal = new Date(2026, 0, 1, 0, 30, 0);
const utcSlice = lateLocal.toISOString().slice(0, 10);
const localSlice = getLocalDateString(lateLocal);
assert(localSlice === '2026-01-01', 'Jan 1 local stays Jan 1');
if (utcSlice !== localSlice) {
  assert(localSlice !== utcSlice, 'local helper disagrees with UTC slice when timezone shifts day');
}

// --- ensureTodayQuests ---
const memory = new MemoryDb();
memory.seed();
const db = memory as unknown as Parameters<typeof ensureTodayQuests>[0];
const today = '2026-05-10';
const tomorrow = '2026-05-11';

resetEnsureTodayQuestsGate();
const first: EnsureTodayQuestsResult = await ensureTodayQuests(db, today);
assert(first.date === today, 'first call reports today');
assert(first.createdCount === 3, `first call creates 3 active templates, got ${first.createdCount}`);
assert(first.skippedCount === 0, 'first call skips none');
assert(memory.countForDate(today) === 3, 'three instances after first call');

resetEnsureTodayQuestsGate();
const second = await ensureTodayQuests(db, today);
assert(second.createdCount === 0, 'second call creates no duplicates');
assert(second.skippedCount === 3, `second call skips 3, got ${second.skippedCount}`);
assert(memory.countForDate(today) === 3, 'still three instances after second call');

resetEnsureTodayQuestsGate();
const [a, b] = await Promise.all([ensureTodayQuests(db, today), ensureTodayQuests(db, today)]);
assert(a.createdCount === 0 && b.createdCount === 0, 'concurrent repeat creates nothing');
assert(memory.countForDate(today) === 3, 'concurrent repeat keeps three');

const completedIndex = memory.instances.findIndex(
  (row) => row.template_id === 1 && row.date === today
);
assert(completedIndex >= 0, 'template 1 instance exists');
memory.instances[completedIndex] = {
  ...memory.instances[completedIndex],
  status: 'completed',
  completed_at: `${today}T12:00:00.000Z`,
};

memory.instances = memory.instances.filter(
  (row) => !(row.template_id === 2 && row.date === today)
);
memory.insertTemplate('Plank', 1);

resetEnsureTodayQuestsGate();
const backfill = await ensureTodayQuests(db, today);
assert(
  backfill.createdCount === 2,
  `backfill creates missing + new template, got ${backfill.createdCount}`
);
assert(memory.countForDate(today) === 4, 'four instances after backfill');

const todayStatuses = memory.statusesForDate(today);
const completed = todayStatuses.find((row) => row.template_id === 1);
assert(completed?.status === 'completed', 'existing completed instance unchanged');

const inactiveInstances = memory.instances.filter((row) => {
  const template = memory.templates.find((t) => t.id === row.template_id);
  return row.date === today && template?.active === 0;
});
assert(inactiveInstances.length === 0, 'inactive templates never get instances');

resetEnsureTodayQuestsGate();
const nextDay = await ensureTodayQuests(db, tomorrow);
assert(
  nextDay.createdCount === 4,
  `new date creates all 4 active templates, got ${nextDay.createdCount}`
);
assert(memory.countForDate(tomorrow) === 4, 'four instances on new date');
assert(memory.countForDate(today) === 4, 'previous day instances preserved');
assert(
  memory.statusesForDate(tomorrow).every((row) => row.status === 'pending'),
  'new day instances start pending'
);

// Adapter-level duplicate ignore (mirrors UNIQUE INDEX + INSERT OR IGNORE)
const dup = await memory.runAsync(
  `INSERT OR IGNORE INTO quest_instance (template_id, date, status, proof_uri, completed_at)
   VALUES (?, ?, 'pending', NULL, NULL)`,
  1,
  today
);
assert(dup.changes === 0, 'duplicate insert ignored');
assert(memory.countForDate(today) === 4, 'duplicate insert did not add a row');

console.log('PASS: local-date helpers and ensureTodayQuests idempotency checks');
