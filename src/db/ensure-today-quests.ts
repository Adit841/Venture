import type { SQLiteDatabase } from 'expo-sqlite';

import { getRestDaySetting } from '@/game/daily-rollover-engine';
import { getLocalDateString, getLocalIsoWeekday } from '@/utils/local-date';

export type EnsureTodayQuestsResult = {
  date: string;
  createdCount: number;
  skippedCount: number;
};

type TemplateRow = { id: number };
type InstanceRow = { template_id: number; status: string };

/**
 * In-flight dedupe so Status + Quests screens can call this concurrently
 * without racing duplicate inserts for the same local day.
 */
let inflight: Promise<EnsureTodayQuestsResult> | null = null;
let inflightDate: string | null = null;

/**
 * Idempotently create pending quest instances for every active template
 * for the given local calendar date (defaults to today).
 *
 * Duplicate prevention relies on:
 * 1. Pre-check of existing instances for the date
 * 2. UNIQUE INDEX on (template_id, date) + INSERT OR IGNORE
 * 3. Single-flight promise for concurrent callers on the same date
 */
export function ensureTodayQuests(
  db: SQLiteDatabase,
  today: string = getLocalDateString()
): Promise<EnsureTodayQuestsResult> {
  if (inflight && inflightDate === today) {
    return inflight;
  }

  inflightDate = today;
  const run = ensureTodayQuestsOnce(db, today).finally(() => {
    if (inflight === run) {
      inflight = null;
      inflightDate = null;
    }
  });
  inflight = run;
  return run;
}

/** Test helper — clears the single-flight gate between cases. */
export function resetEnsureTodayQuestsGate(): void {
  inflight = null;
  inflightDate = null;
}

async function ensureTodayQuestsOnce(
  db: SQLiteDatabase,
  today: string
): Promise<EnsureTodayQuestsResult> {
  const restDay = await getRestDaySetting(db);
  if (getLocalIsoWeekday(today) === restDay) {
    // Configured weekly rest day — no daily instances.
    return { date: today, createdCount: 0, skippedCount: 0 };
  }

  const templates = await db.getAllAsync<TemplateRow>(
    `SELECT id FROM quest_template WHERE active = 1 ORDER BY id ASC`
  );

  if (templates.length === 0) {
    return { date: today, createdCount: 0, skippedCount: 0 };
  }

  const existing = await db.getAllAsync<InstanceRow>(
    `SELECT template_id, status FROM quest_instance WHERE date = ?`,
    today
  );
  const existingByTemplate = new Map(existing.map((row) => [row.template_id, row]));

  let createdCount = 0;
  let skippedCount = 0;

  await db.withTransactionAsync(async () => {
    for (const template of templates) {
      if (existingByTemplate.has(template.id)) {
        skippedCount += 1;
        continue;
      }

      const result = await db.runAsync(
        `INSERT OR IGNORE INTO quest_instance (template_id, date, status, proof_uri, completed_at)
         VALUES (?, ?, 'pending', NULL, NULL)`,
        template.id,
        today
      );

      if (result.changes > 0) {
        createdCount += 1;
        existingByTemplate.set(template.id, { template_id: template.id, status: 'pending' });
      } else {
        // Concurrent insert won the unique index race.
        skippedCount += 1;
      }
    }
  });

  return { date: today, createdCount, skippedCount };
}
