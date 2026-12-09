import type { SQLiteDatabase } from 'expo-sqlite';

import { getRestDaySetting } from '@/game/daily-rollover-engine';
import {
  getDailyCaps,
  selectTemplatesWithinWorkload,
  type WorkloadTemplate,
} from '@/game/safety-engine';
import { getLocalDateString, getLocalIsoWeekday } from '@/utils/local-date';

export type EnsureTodayQuestsResult = {
  date: string;
  createdCount: number;
  skippedCount: number;
  /** Physical templates deferred by workload caps (not deleted — just not assigned today). */
  deferredByWorkload: number;
};

type TemplateRow = {
  id: number;
  category: string;
  timer_seconds: number | null;
};
type InstanceRow = { template_id: number; status: string };

/**
 * In-flight dedupe so Status + Quests screens can call this concurrently
 * without racing duplicate inserts for the same local day.
 */
let inflight: Promise<EnsureTodayQuestsResult> | null = null;
let inflightDate: string | null = null;

/**
 * Idempotently create pending quest instances for active templates
 * that fit today's workload caps (defaults to today).
 *
 * Duplicate prevention relies on:
 * 1. Pre-check of existing instances for the date
 * 2. UNIQUE INDEX on (template_id, date) + INSERT OR IGNORE
 * 3. Single-flight promise for concurrent callers on the same date
 * 4. Physical count + estimated duration caps from settings.daily_caps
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
    return { date: today, createdCount: 0, skippedCount: 0, deferredByWorkload: 0 };
  }

  const templates = await db.getAllAsync<TemplateRow>(
    `SELECT id, category, timer_seconds FROM quest_template WHERE active = 1 ORDER BY id ASC`
  );

  if (templates.length === 0) {
    return { date: today, createdCount: 0, skippedCount: 0, deferredByWorkload: 0 };
  }

  const existing = await db.getAllAsync<InstanceRow>(
    `SELECT template_id, status FROM quest_instance WHERE date = ?`,
    today
  );
  const existingByTemplate = new Set(existing.map((row) => row.template_id));

  // Count physical load already assigned today so re-runs do not exceed caps.
  let alreadyPhysical = 0;
  let alreadyMinutes = 0;
  for (const template of templates) {
    if (!existingByTemplate.has(template.id) || template.category !== 'physical') {
      continue;
    }
    alreadyPhysical += 1;
    if (template.timer_seconds != null && template.timer_seconds > 0) {
      alreadyMinutes += Math.ceil(template.timer_seconds / 60);
    }
  }

  const caps = await getDailyCaps(db);
  const workloadTemplates: WorkloadTemplate[] = templates.map((row) => ({
    id: row.id,
    category: row.category,
    timerSeconds: row.timer_seconds,
  }));

  // Only evaluate templates that are not already assigned.
  const candidates = workloadTemplates.filter((row) => !existingByTemplate.has(row.id));
  const selection = selectTemplatesWithinWorkload(candidates, caps, {
    count: alreadyPhysical,
    minutes: alreadyMinutes,
  });

  let createdCount = 0;
  let skippedCount = existingByTemplate.size;

  await db.withTransactionAsync(async () => {
    for (const template of selection.selected) {
      const result = await db.runAsync(
        `INSERT OR IGNORE INTO quest_instance (template_id, date, status, proof_uri, completed_at)
         VALUES (?, ?, 'pending', NULL, NULL)`,
        template.id,
        today
      );

      if (result.changes > 0) {
        createdCount += 1;
      } else {
        skippedCount += 1;
      }
    }
  });

  return {
    date: today,
    createdCount,
    skippedCount,
    deferredByWorkload: selection.deferredPhysical.length,
  };
}
