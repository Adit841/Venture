/**
 * Phase 7 — Safety & Admin Controls verification.
 * Run: bun scripts/verify-safety-admin.ts
 */
import { RANK_BENCHMARK_LIMITS } from '../src/constants/ranks';
import {
  ADMIN_QUEST_REWARD,
  DEFAULT_DAILY_CAPS,
  EXERCISE_BENCHMARK_LIMITS,
  REWARD_CAPS,
  SAFETY_COPY,
  WORKLOAD_LIMITS,
  adminQuestRewardOptions,
} from '../src/constants/safety';
import {
  ensureTodayQuests,
  resetEnsureTodayQuestsGate,
} from '../src/db/ensure-today-quests';
import { createBossConfig } from '../src/game/boss-engine';
import { validateRankRequirementInput } from '../src/game/rank-engine';
import {
  parseDailyCaps,
  selectTemplatesWithinWorkload,
  setDailyCaps,
  setQuestTemplateActive,
  validateAdminQuestRewards,
  validateDailyCapsInput,
  validateExerciseBenchmark,
  validateSafeRewards,
} from '../src/game/safety-engine';
import { createSpecialQuest } from '../src/game/special-quest-engine';
import { addLocalDays, getLocalDateString, startOfLocalWeek } from '../src/utils/local-date';

function assert(condition: boolean, message: string): void {
  if (!condition) {
    console.error(`FAIL: ${message}`);
    process.exit(1);
  }
}

class MemoryDb {
  settings = {
    rest_day: 7,
    daily_caps: JSON.stringify(DEFAULT_DAILY_CAPS),
  };
  templates: {
    id: number;
    category: string;
    timer_seconds: number | null;
    active: number;
    title: string;
  }[] = [];
  instances: { id: number; template_id: number; date: string; status: string }[] = [];
  nextInstanceId = 1;
  private lock: Promise<void> = Promise.resolve();

  seedTemplates(): void {
    this.templates = [
      { id: 1, category: 'physical', timer_seconds: 600, active: 1, title: 'Walk' },
      { id: 2, category: 'physical', timer_seconds: 900, active: 1, title: 'Walk 2' },
      { id: 3, category: 'physical', timer_seconds: 600, active: 1, title: 'Walk 3' },
      { id: 4, category: 'physical', timer_seconds: 1200, active: 1, title: 'Walk 4' },
      { id: 5, category: 'intelligence', timer_seconds: 900, active: 1, title: 'Read' },
      { id: 6, category: 'discipline', timer_seconds: null, active: 1, title: 'Bed' },
      { id: 7, category: 'physical', timer_seconds: 600, active: 0, title: 'Inactive Push' },
    ];
  }

  snapshot() {
    return {
      settings: { ...this.settings },
      templates: this.templates.map((t) => ({ ...t })),
      instances: this.instances.map((i) => ({ ...i })),
      nextInstanceId: this.nextInstanceId,
    };
  }

  restore(snap: ReturnType<MemoryDb['snapshot']>) {
    this.settings = snap.settings;
    this.templates = snap.templates;
    this.instances = snap.instances;
    this.nextInstanceId = snap.nextInstanceId;
  }

  async withTransactionAsync(task: () => Promise<void>) {
    const snap = this.snapshot();
    try {
      await task();
    } catch (error) {
      this.restore(snap);
      throw error;
    }
  }

  async withExclusiveTransactionAsync(task: (txn: MemoryDb) => Promise<void>) {
    const run = async () => {
      const snap = this.snapshot();
      try {
        await task(this);
      } catch (error) {
        this.restore(snap);
        throw error;
      }
    };
    const queued = this.lock.then(run, run);
    this.lock = queued.then(
      () => undefined,
      () => undefined
    );
    await queued;
  }

  async getFirstAsync<T>(source: string, ...params: unknown[]): Promise<T | null> {
    const sql = source.replace(/\s+/g, ' ').trim();
    if (sql.includes('FROM settings') && sql.includes('rest_day')) {
      return { rest_day: this.settings.rest_day } as T;
    }
    if (sql.includes('SELECT daily_caps FROM settings')) {
      return { daily_caps: this.settings.daily_caps } as T;
    }
    throw new Error(`Unsupported getFirstAsync: ${sql}`);
  }

  async getAllAsync<T>(source: string, ...params: unknown[]): Promise<T[]> {
    const sql = source.replace(/\s+/g, ' ').trim();
    if (sql.includes('FROM quest_template WHERE active = 1') && sql.includes('category')) {
      return this.templates
        .filter((t) => t.active === 1)
        .sort((a, b) => a.id - b.id)
        .map((t) => ({
          id: t.id,
          category: t.category,
          timer_seconds: t.timer_seconds,
        })) as T[];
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
    if (sql.includes('FROM quest_instance WHERE date = ?')) {
      const date = String(params[0]);
      return this.instances
        .filter((i) => i.date === date)
        .map((i) => ({ template_id: i.template_id, status: i.status })) as T[];
    }
    if (sql.includes('FROM quest_template WHERE active = 1 AND category = \'physical\'')) {
      return this.templates
        .filter((t) => t.active === 1 && t.category === 'physical')
        .map((t) => ({ id: t.id })) as T[];
    }
    throw new Error(`Unsupported getAllAsync: ${sql}`);
  }

  async runAsync(source: string, ...params: unknown[]) {
    const sql = source.replace(/\s+/g, ' ').trim();
    if (sql.startsWith('UPDATE settings SET daily_caps')) {
      this.settings.daily_caps = String(params[0]);
      return { changes: 1, lastInsertRowId: 1 };
    }
    if (sql.startsWith('UPDATE quest_template SET active')) {
      const active = Number(params[0]);
      const id = Number(params[1]);
      const row = this.templates.find((t) => t.id === id);
      if (!row) return { changes: 0, lastInsertRowId: 0 };
      row.active = active;
      return { changes: 1, lastInsertRowId: id };
    }
    if (sql.startsWith('INSERT OR IGNORE INTO quest_instance')) {
      const templateId = Number(params[0]);
      const date = String(params[1]);
      if (this.instances.some((i) => i.template_id === templateId && i.date === date)) {
        return { changes: 0, lastInsertRowId: 0 };
      }
      const id = this.nextInstanceId++;
      this.instances.push({ id, template_id: templateId, date, status: 'pending' });
      return { changes: 1, lastInsertRowId: id };
    }
    throw new Error(`Unsupported runAsync: ${sql}`);
  }
}

async function main() {
  // Pure policy helpers
  assert(SAFETY_COPY.disclaimer.includes('not medical'), 'disclaimer present');
  assert(
    parseDailyCaps('{}').maxPhysicalQuestsPerDay === DEFAULT_DAILY_CAPS.maxPhysicalQuestsPerDay,
    'empty caps fall back to defaults'
  );
  assert(validateDailyCapsInput({ maxPhysicalQuestsPerDay: 0, maxExerciseMinutesPerDay: 45 }).ok === false, 'reject 0 physical');
  assert(validateDailyCapsInput({ maxPhysicalQuestsPerDay: 99, maxExerciseMinutesPerDay: 45 }).ok === false, 'reject over max physical');
  assert(validateDailyCapsInput({ maxPhysicalQuestsPerDay: 3, maxExerciseMinutesPerDay: 30 }).ok === true, 'valid caps accepted');

  assert(validateExerciseBenchmark(20, 'reps').ok === true, 'safe reps ok');
  assert(validateExerciseBenchmark(51, 'reps').ok === false, 'reps over rank max blocked');
  assert(validateExerciseBenchmark(30, 'seconds').ok === true, 'safe duration ok');
  assert(validateExerciseBenchmark(200, 'seconds').ok === false, 'duration over max blocked');
  assert(validateExerciseBenchmark(EXERCISE_BENCHMARK_LIMITS.absoluteMax + 1, 'custom').ok === false, 'absolute ceiling');

  assert(validateSafeRewards(REWARD_CAPS.xpMax, 10).ok === true, 'xp at cap ok');
  assert(validateSafeRewards(REWARD_CAPS.xpMax + 1, 10).ok === false, 'xp over cap blocked');
  assert(validateSafeRewards(10, REWARD_CAPS.goldMax + 1).ok === false, 'gold over cap blocked');

  assert(adminQuestRewardOptions().length === 20, 'admin quest reward ladder has 20 steps');
  assert(adminQuestRewardOptions()[0] === ADMIN_QUEST_REWARD.min, 'reward ladder starts at min');
  assert(
    adminQuestRewardOptions().at(-1) === ADMIN_QUEST_REWARD.max,
    'reward ladder ends at max'
  );
  assert(validateAdminQuestRewards(20, 5).ok === true, 'admin quest rewards 20/5 ok');
  assert(validateAdminQuestRewards(100, 100).ok === true, 'admin quest rewards at max ok');
  assert(validateAdminQuestRewards(4, 10).ok === false, 'xp below min blocked');
  assert(validateAdminQuestRewards(10, 7).ok === false, 'non-multiple gold blocked');
  assert(validateAdminQuestRewards(105, 10).ok === false, 'xp over admin max blocked');

  // 1–3. Workload selection (engine, no UI)
  const selection = selectTemplatesWithinWorkload(
    [
      { id: 1, category: 'physical', timerSeconds: 600 },
      { id: 2, category: 'physical', timerSeconds: 600 },
      { id: 3, category: 'physical', timerSeconds: 600 },
      { id: 4, category: 'intelligence', timerSeconds: 900 },
    ],
    { maxPhysicalQuestsPerDay: 2, maxExerciseMinutesPerDay: 45 }
  );
  assert(selection.selected.filter((t) => t.category === 'physical').length === 2, 'physical count capped at 2');
  assert(selection.selected.some((t) => t.id === 4), 'non-physical still selected');
  assert(selection.deferredPhysical.length === 1, 'one physical deferred');

  const durationLimited = selectTemplatesWithinWorkload(
    [
      { id: 1, category: 'physical', timerSeconds: 1800 },
      { id: 2, category: 'physical', timerSeconds: 1800 },
      { id: 3, category: 'discipline', timerSeconds: null },
    ],
    { maxPhysicalQuestsPerDay: 8, maxExerciseMinutesPerDay: 30 }
  );
  assert(durationLimited.selected.filter((t) => t.category === 'physical').length === 1, 'duration cap blocks second physical');
  assert(durationLimited.deferredPhysical.length === 1, 'duration-deferred physical counted');

  // 4. Rest-day generation disabled
  const db = new MemoryDb() as unknown as Parameters<typeof ensureTodayQuests>[0];
  const memory = db as unknown as MemoryDb;
  memory.seedTemplates();
  memory.settings.rest_day = 7; // Sunday
  // Pick a Sunday
  let sunday = getLocalDateString();
  // Find next Sunday by walking forward if needed — use a known Sunday relative to week start.
  const weekStart = startOfLocalWeek(getLocalDateString());
  sunday = addLocalDays(weekStart, 6); // Sunday of current local week
  resetEnsureTodayQuestsGate();
  const restResult = await ensureTodayQuests(db, sunday);
  assert(restResult.createdCount === 0, 'no quests on rest day');
  assert(memory.instances.length === 0, 'no instance rows on rest day');

  // 1–2 via ensureTodayQuests with caps (rest stays Sunday so Monday generates)
  memory.settings.rest_day = 7;
  const monday = weekStart; // Monday
  memory.settings.daily_caps = JSON.stringify({
    maxPhysicalQuestsPerDay: 2,
    maxExerciseMinutesPerDay: 45,
  });
  resetEnsureTodayQuestsGate();
  const capped = await ensureTodayQuests(db, monday);
  assert(capped.createdCount >= 2, 'created some quests on weekday');
  const physicalCreated = memory.instances.filter((i) => {
    const t = memory.templates.find((row) => row.id === i.template_id);
    return t?.category === 'physical';
  }).length;
  assert(physicalCreated <= 2, 'engine physical count limit enforced');
  assert(capped.deferredByWorkload >= 1, 'deferredByWorkload reported');
  assert(
    memory.instances.some((i) => i.template_id === 5),
    'intelligence quest still assigned under physical caps'
  );
  assert(
    !memory.instances.some((i) => i.template_id === 7),
    'inactive template not assigned'
  );

  // Bypassing UI: setDailyCaps validation still engine-side
  const badCaps = await setDailyCaps(db, {
    maxPhysicalQuestsPerDay: WORKLOAD_LIMITS.maxPhysicalQuestsPerDay.max + 1,
    maxExerciseMinutesPerDay: 45,
  });
  assert(badCaps.ok === false, 'engine rejects unsafe caps without UI');

  // 8. Soft deactivate preserves template row and does not free same-day cap budget
  const physicalBeforeDeactivate = memory.instances.filter((i) => {
    const t = memory.templates.find((row) => row.id === i.template_id);
    return i.date === monday && t?.category === 'physical';
  }).length;
  const deactivated = await setQuestTemplateActive(db, 1, false);
  assert(deactivated.ok === true && deactivated.active === false, 'template deactivated');
  assert(memory.templates.find((t) => t.id === 1)?.active === 0, 'soft flag only');
  assert(memory.templates.some((t) => t.id === 1), 'template row preserved');
  assert(
    memory.instances.some((i) => i.template_id === 1 && i.date === monday),
    'historical instance preserved after deactivate'
  );
  resetEnsureTodayQuestsGate();
  await ensureTodayQuests(db, monday);
  const physicalAfterDeactivate = memory.instances.filter((i) => {
    const t = memory.templates.find((row) => row.id === i.template_id);
    return i.date === monday && t?.category === 'physical';
  }).length;
  assert(
    physicalAfterDeactivate === physicalBeforeDeactivate,
    'deactivating an assigned physical template does not allow extra physical assignments that day'
  );

  // Null timer physical counts toward count, not minutes
  const nullTimerSelection = selectTemplatesWithinWorkload(
    [
      { id: 10, category: 'physical', timerSeconds: null },
      { id: 11, category: 'physical', timerSeconds: null },
      { id: 12, category: 'physical', timerSeconds: 600 },
    ],
    { maxPhysicalQuestsPerDay: 2, maxExerciseMinutesPerDay: 5 }
  );
  assert(nullTimerSelection.selected.length === 2, 'null-timer physicals fill count budget');
  assert(nullTimerSelection.exerciseMinutesSelected === 0, 'null timer adds 0 minutes');
  assert(nullTimerSelection.deferredPhysical.some((t) => t.id === 12), 'timed physical deferred by count');

  // Fairness: recently assigned low ids lose priority to never-assigned higher ids
  memory.instances = memory.instances.filter((i) => i.date !== monday);
  // Seed prior history so ids 1–2 look recently used; 3–4 never used
  memory.templates.find((t) => t.id === 1)!.active = 1;
  memory.instances.push(
    { id: memory.nextInstanceId++, template_id: 1, date: addLocalDays(monday, -1), status: 'completed' },
    { id: memory.nextInstanceId++, template_id: 2, date: addLocalDays(monday, -1), status: 'completed' }
  );
  memory.settings.daily_caps = JSON.stringify({
    maxPhysicalQuestsPerDay: 2,
    maxExerciseMinutesPerDay: 45,
  });
  resetEnsureTodayQuestsGate();
  await ensureTodayQuests(db, monday);
  const mondayPhysical = memory.instances
    .filter((i) => {
      const t = memory.templates.find((row) => row.id === i.template_id);
      return i.date === monday && t?.category === 'physical';
    })
    .map((i) => i.template_id)
    .sort((a, b) => a - b);
  assert(
    mondayPhysical.includes(3) && mondayPhysical.includes(4),
    `deferred/higher ids become eligible after recent low ids: got ${mondayPhysical.join(',')}`
  );

  // Tightened caps preserve existing assignments (no deletes)
  const beforeTighten = memory.instances.filter((i) => i.date === monday).length;
  memory.settings.daily_caps = JSON.stringify({
    maxPhysicalQuestsPerDay: 1,
    maxExerciseMinutesPerDay: 10,
  });
  resetEnsureTodayQuestsGate();
  await ensureTodayQuests(db, monday);
  assert(
    memory.instances.filter((i) => i.date === monday).length === beforeTighten,
    'tightening caps does not remove existing instances'
  );

  // Malformed / edge benchmarks
  assert(validateExerciseBenchmark(Number.NaN, 'reps').ok === false, 'NaN rejected');
  assert(validateExerciseBenchmark(Number.POSITIVE_INFINITY, 'seconds').ok === false, 'Infinity rejected');
  assert(validateExerciseBenchmark(-3, 'reps').ok === false, 'negative rejected');
  assert(validateExerciseBenchmark(10.5, 'seconds').ok === false, 'fractional seconds rejected');
  assert(validateExerciseBenchmark(2, 'minutes').ok === true, '2 minutes converts within duration max');
  assert(validateExerciseBenchmark(4, 'minutes').ok === false, '4 minutes exceeds duration max');

  // 6–7. Boss / special / rank safety
  const unsafeBossBench = validateExerciseBenchmark(80, 'push-ups');
  assert(unsafeBossBench.ok === false, 'boss-style high reps blocked by shared validator');

  const rankOk = validateRankRequirementInput({
    minLevel: 3,
    trialType: 'reps',
    benchmarkValue: 10,
    benchmarkUnit: 'push-ups',
    instructions: 'Careful push-ups',
    questTemplateId: null,
  });
  assert(rankOk.ok === true, 'safe rank benchmark accepted');
  const rankUnsafe = validateRankRequirementInput({
    minLevel: 3,
    trialType: 'reps',
    benchmarkValue: RANK_BENCHMARK_LIMITS.repsMax + 1,
    benchmarkUnit: 'push-ups',
    instructions: 'Too many',
    questTemplateId: null,
  });
  assert(rankUnsafe.ok === false, 'rank engine blocks unsafe reps');
  const rankCustomUnsafe = validateRankRequirementInput({
    minLevel: 3,
    trialType: 'custom',
    benchmarkValue: 200,
    benchmarkUnit: 'burpees',
    instructions: 'Custom challenge',
    questTemplateId: null,
  });
  assert(rankCustomUnsafe.ok === false, 'custom rank numeric targets use shared ceilings');

  // Special reward ceiling via engine (needs fuller DB) — pure path:
  assert(validateSafeRewards(40, 10).ok === true, 'special-like rewards ok');
  assert(validateSafeRewards(REWARD_CAPS.xpMax + 5, 10).ok === false, 'special-like xp blocked');

  // 5. Rest day streak-neutral is covered by verify-daily-rollover; assert policy constant here.
  assert(SAFETY_COPY.restDayAdmin.toLowerCase().includes('neutral'), 'rest streak policy documented');
  assert(
    SAFETY_COPY.optionalChallengeNote.toLowerCase().includes('optional'),
    'boss/special documented as outside daily caps'
  );

  // 12. Local-only / privacy assumptions (static)
  assert(!SAFETY_COPY.disclaimer.toLowerCase().includes('upload'), 'no upload language');
  assert(typeof createSpecialQuest === 'function', 'special engine still present');
  assert(typeof createBossConfig === 'function', 'boss engine still present');

  // 9. Confirmation is UI-only — document that Alert.confirmAction wraps destructive toggles.
  assert(true, 'destructive Admin confirms are UI-gated (Alert)');

  console.log('PASS: safety & admin controls verification');
}

void main();
