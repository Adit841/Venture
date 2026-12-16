/**
 * Migration 16 → 17 safety: additive rollover_hold_since only.
 * Existing hunter XP / gold / streak must stay unchanged.
 * Run: bun scripts/verify-migration-v17.ts
 */
import {
  ensurePhase17Schema,
  hasPhase17Schema,
} from '../src/db/migrate';

function assert(condition: boolean, message: string): void {
  if (!condition) {
    console.error(`FAIL: ${message}`);
    process.exit(1);
  }
}

type Column = { name: string };

/**
 * Minimal expo-sqlite stand-in for the Phase 17 ALTER + hunter integrity check.
 */
class MigrationMemoryDb {
  settingsColumns: Column[] = [
    { name: 'id' },
    { name: 'admin_pin_hash' },
    { name: 'rest_day' },
    { name: 'notification_time' },
    { name: 'daily_caps' },
    { name: 'last_rollover_date' },
  ];
  hunter = {
    xp: 87,
    gold: 155,
    streak: 6,
    longest_streak: 9,
    level: 4,
  };
  outcomes = [{ date: '2026-05-12', outcome: 'success' }];
  rollover_hold_since: string | null = null;
  userVersion = 16;
  alterCount = 0;

  async execAsync(sql: string): Promise<void> {
    const normalized = sql.replace(/\s+/g, ' ').trim();
    if (normalized.includes('ALTER TABLE settings ADD COLUMN rollover_hold_since')) {
      if (!this.settingsColumns.some((c) => c.name === 'rollover_hold_since')) {
        this.settingsColumns.push({ name: 'rollover_hold_since' });
        this.alterCount += 1;
      }
      return;
    }
    if (normalized.startsWith('PRAGMA user_version')) {
      const match = normalized.match(/user_version\s*=\s*(\d+)/);
      if (match) this.userVersion = Number(match[1]);
      return;
    }
    throw new Error(`Unsupported execAsync: ${normalized}`);
  }

  async getAllAsync<T>(sql: string): Promise<T[]> {
    const normalized = sql.replace(/\s+/g, ' ').trim();
    if (normalized.includes('PRAGMA table_info(settings)')) {
      return this.settingsColumns as T[];
    }
    throw new Error(`Unsupported getAllAsync: ${normalized}`);
  }

  async getFirstAsync<T>(sql: string): Promise<T | null> {
    const normalized = sql.replace(/\s+/g, ' ').trim();
    if (normalized.includes('FROM hunter')) {
      return { ...this.hunter } as T;
    }
    if (normalized.includes('FROM daily_outcome')) {
      return this.outcomes[0] as T;
    }
    if (normalized.includes('rollover_hold_since') && normalized.includes('FROM settings')) {
      return { rollover_hold_since: this.rollover_hold_since } as T;
    }
    if (normalized.includes('user_version')) {
      return { user_version: this.userVersion } as T;
    }
    throw new Error(`Unsupported getFirstAsync: ${normalized}`);
  }

  async runAsync(): Promise<{ changes: number }> {
    return { changes: 0 };
  }
}

const memory = new MigrationMemoryDb();
const db = memory as unknown as Parameters<typeof ensurePhase17Schema>[0];

const before = { ...memory.hunter };
assert((await hasPhase17Schema(db)) === false, 'v16 lacks rollover_hold_since');

await ensurePhase17Schema(db);
memory.userVersion = 17;

assert((await hasPhase17Schema(db)) === true, 'v17 has rollover_hold_since');
assert(
  memory.settingsColumns.some((c) => c.name === 'rollover_hold_since'),
  'settings.rollover_hold_since column added'
);
assert(memory.alterCount === 1, 'ALTER ran once');

assert(memory.hunter.xp === before.xp, `xp unchanged (${before.xp} → ${memory.hunter.xp})`);
assert(memory.hunter.gold === before.gold, `gold unchanged (${before.gold} → ${memory.hunter.gold})`);
assert(
  memory.hunter.streak === before.streak,
  `streak unchanged (${before.streak} → ${memory.hunter.streak})`
);
assert(
  memory.hunter.longest_streak === before.longest_streak,
  `longest_streak unchanged (${before.longest_streak} → ${memory.hunter.longest_streak})`
);
assert(
  memory.hunter.level === before.level,
  `level unchanged (${before.level} → ${memory.hunter.level})`
);
assert(memory.outcomes[0]?.outcome === 'success', 'existing daily_outcome untouched');
assert(memory.rollover_hold_since == null, 'new hold column defaults to NULL');

// Idempotent re-run must not disturb data or re-ALTER.
await ensurePhase17Schema(db);
assert(memory.alterCount === 1, 'idempotent ensurePhase17Schema does not re-ALTER');
assert(
  memory.hunter.xp === before.xp &&
    memory.hunter.gold === before.gold &&
    memory.hunter.streak === before.streak,
  'idempotent ensurePhase17Schema leaves hunter unchanged'
);

console.log('PASS: migration 16→17 keeps XP, gold, and streak unchanged');
