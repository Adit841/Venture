/**
 * Phase 5 rank & progression verification.
 * Run: bun scripts/verify-rank-progression.ts
 */
import { xpRequiredForLevel } from '../src/constants/game';
import {
  getNextRank,
  getTitleForRank,
  isImmediateNextRank,
  RANK_BENCHMARK_LIMITS,
} from '../src/constants/ranks';
import { applyXpGain } from '../src/game/progression-engine';
import {
  approveRankTrial,
  getRankLadder,
  getRankProgressSnapshot,
  REQUIREMENT_CHANGED_REJECTION_REASON,
  rejectRankTrial,
  submitRankTrial,
  updateRankRequirement,
  validateRankRequirementInput,
} from '../src/game/rank-engine';
import type { Rank, RankTrialStatus } from '../src/types/hunter';

function assert(condition: boolean, message: string): void {
  if (!condition) {
    console.error(`FAIL: ${message}`);
    process.exit(1);
  }
}

type Requirement = {
  to_rank: string;
  min_level: number;
  trial_type: string;
  benchmark_value: number | null;
  benchmark_unit: string;
  instructions: string;
  quest_template_id: number | null;
  sort_order: number;
  active: number;
};

type Trial = {
  id: number;
  from_rank: string;
  to_rank: string;
  status: RankTrialStatus;
  note: string | null;
  result_value: number | null;
  submitted_at: string;
  resolved_at: string | null;
  rejection_reason: string | null;
  requirement_trial_type: string | null;
  requirement_min_level: number | null;
  requirement_benchmark_value: number | null;
  requirement_benchmark_unit: string | null;
  requirement_instructions: string | null;
  requirement_quest_template_id: number | null;
};

type Advancement = {
  id: number;
  from_rank: string;
  to_rank: string;
  trial_id: number | null;
  advanced_at: string;
};

class MemoryDb {
  hunter = { rank: 'E' as Rank, level: 1, xp: 0, gold: 50 };
  requirements: Requirement[] = [];
  trials: Trial[] = [];
  advancements: Advancement[] = [];
  questTemplates: { id: number }[] = [{ id: 1 }, { id: 2 }];
  nextTrialId = 1;
  private nextAdvancementId = 1;
  private exclusiveLock: Promise<void> = Promise.resolve();

  seedDefaults(): void {
    this.requirements = [
      {
        to_rank: 'D',
        min_level: 3,
        trial_type: 'reps',
        benchmark_value: 10,
        benchmark_unit: 'push-ups',
        instructions: 'Do 10 push-ups',
        quest_template_id: null,
        sort_order: 1,
        active: 1,
      },
      {
        to_rank: 'C',
        min_level: 5,
        trial_type: 'duration',
        benchmark_value: 30,
        benchmark_unit: 'seconds',
        instructions: 'Hold plank 30s',
        quest_template_id: null,
        sort_order: 2,
        active: 1,
      },
      {
        to_rank: 'B',
        min_level: 8,
        trial_type: 'custom',
        benchmark_value: null,
        benchmark_unit: '',
        instructions: 'Custom trial',
        quest_template_id: null,
        sort_order: 3,
        active: 1,
      },
    ];
  }

  async getFirstAsync<T>(source: string, ...params: unknown[]): Promise<T | null> {
    const sql = source.replace(/\s+/g, ' ').trim();

    if (sql.includes('FROM hunter WHERE id = 1')) {
      return {
        rank: this.hunter.rank,
        level: this.hunter.level,
        xp: this.hunter.xp,
      } as T;
    }

    if (sql.includes('FROM rank_requirement WHERE to_rank = ?')) {
      const toRank = String(params[0]);
      const row = this.requirements.find((r) => r.to_rank === toRank);
      return (row as T) ?? null;
    }

    if (sql.includes('FROM quest_template WHERE id = ?')) {
      const id = Number(params[0]);
      const row = this.questTemplates.find((t) => t.id === id);
      return (row as T) ?? null;
    }

    if (sql.includes('FROM rank_trial') && sql.includes('WHERE id = ?')) {
      const id = Number(params[0]);
      const row = this.trials.find((t) => t.id === id);
      return (row as T) ?? null;
    }

    if (
      sql.includes('FROM rank_trial') &&
      sql.includes("status = 'awaiting_approval'") &&
      sql.includes('to_rank = ?') &&
      sql.includes('SELECT id FROM')
    ) {
      const toRank = String(params[0]);
      const row = this.trials.find(
        (t) => t.to_rank === toRank && t.status === 'awaiting_approval'
      );
      return row ? ({ id: row.id } as T) : null;
    }

    if (sql.includes('FROM rank_trial') && sql.includes('ORDER BY id DESC') && sql.includes('LIMIT 1')) {
      const toRank = String(params[0]);
      const rows = this.trials.filter((t) => t.to_rank === toRank).sort((a, b) => b.id - a.id);
      return (rows[0] as T) ?? null;
    }

    throw new Error(`Unsupported getFirstAsync: ${sql}`);
  }

  async getAllAsync<T>(source: string, ...params: unknown[]): Promise<T[]> {
    const sql = source.replace(/\s+/g, ' ').trim();
    if (sql.includes('FROM rank_requirement')) {
      return [...this.requirements].sort((a, b) => a.sort_order - b.sort_order) as T[];
    }
    if (sql.includes("FROM rank_trial") && sql.includes("awaiting_approval")) {
      return this.trials.filter((t) => t.status === 'awaiting_approval') as T[];
    }
    throw new Error(`Unsupported getAllAsync: ${sql}`);
  }

  async runAsync(source: string, ...params: unknown[]) {
    const sql = source.replace(/\s+/g, ' ').trim();

    if (sql.startsWith('INSERT INTO rank_trial')) {
      const id = this.nextTrialId++;
      this.trials.push({
        id,
        from_rank: String(params[0]),
        to_rank: String(params[1]),
        status: 'awaiting_approval',
        note: params[2] == null ? null : String(params[2]),
        result_value: params[3] == null ? null : Number(params[3]),
        submitted_at: String(params[4]),
        resolved_at: null,
        rejection_reason: null,
        requirement_trial_type: params[5] == null ? null : String(params[5]),
        requirement_min_level: params[6] == null ? null : Number(params[6]),
        requirement_benchmark_value: params[7] == null ? null : Number(params[7]),
        requirement_benchmark_unit: params[8] == null ? null : String(params[8]),
        requirement_instructions: params[9] == null ? null : String(params[9]),
        requirement_quest_template_id: params[10] == null ? null : Number(params[10]),
      });
      return { changes: 1, lastInsertRowId: id };
    }

    if (sql.includes("SET status = 'approved'") && sql.includes('rank_trial')) {
      const id = Number(params[1]);
      const row = this.trials.find((t) => t.id === id && t.status === 'awaiting_approval');
      if (!row) return { changes: 0, lastInsertRowId: 0 };
      row.status = 'approved';
      row.resolved_at = String(params[0]);
      row.rejection_reason = null;
      return { changes: 1, lastInsertRowId: 0 };
    }

    // Bulk invalidate pending trials for a target rank (requirement edit).
    if (
      sql.includes("SET status = 'rejected'") &&
      sql.includes('rank_trial') &&
      sql.includes('to_rank = ?') &&
      sql.includes("status = 'awaiting_approval'")
    ) {
      const resolvedAt = String(params[0]);
      const reason = params[1] == null ? null : String(params[1]);
      const toRank = String(params[2]);
      let changes = 0;
      for (const row of this.trials) {
        if (row.to_rank === toRank && row.status === 'awaiting_approval') {
          row.status = 'rejected';
          row.resolved_at = resolvedAt;
          row.rejection_reason = reason;
          changes += 1;
        }
      }
      return { changes, lastInsertRowId: 0 };
    }

    if (sql.includes("SET status = 'rejected'") && sql.includes('rank_trial')) {
      const id = Number(params[2]);
      const row = this.trials.find((t) => t.id === id && t.status === 'awaiting_approval');
      if (!row) return { changes: 0, lastInsertRowId: 0 };
      row.status = 'rejected';
      row.resolved_at = String(params[0]);
      row.rejection_reason = params[1] == null ? null : String(params[1]);
      return { changes: 1, lastInsertRowId: 0 };
    }

    if (sql.startsWith('UPDATE hunter') && sql.includes('SET rank = ?')) {
      const toRank = String(params[0]) as Rank;
      // Newer engine also writes title: SET rank = ?, title = ? WHERE ... rank = ?
      const fromRank = String(params.length >= 3 ? params[2] : params[1]);
      if (this.hunter.rank !== fromRank) return { changes: 0, lastInsertRowId: 0 };
      this.hunter.rank = toRank;
      if (params.length >= 3) {
        (this.hunter as { title?: string }).title = String(params[1]);
      }
      return { changes: 1, lastInsertRowId: 0 };
    }

    if (sql.startsWith('INSERT INTO rank_advancement')) {
      const id = this.nextAdvancementId++;
      this.advancements.push({
        id,
        from_rank: String(params[0]),
        to_rank: String(params[1]),
        trial_id: Number(params[2]),
        advanced_at: String(params[3]),
      });
      return { changes: 1, lastInsertRowId: id };
    }

    if (sql.startsWith('UPDATE rank_requirement')) {
      const toRank = String(params[7]);
      const row = this.requirements.find((r) => r.to_rank === toRank);
      if (!row) return { changes: 0, lastInsertRowId: 0 };
      row.min_level = Number(params[0]);
      row.trial_type = String(params[1]);
      row.benchmark_value = params[2] == null ? null : Number(params[2]);
      row.benchmark_unit = String(params[3]);
      row.instructions = String(params[4]);
      row.quest_template_id = params[5] == null ? null : Number(params[5]);
      row.active = Number(params[6]);
      return { changes: 1, lastInsertRowId: 0 };
    }

    throw new Error(`Unsupported runAsync: ${sql}`);
  }

  private async runTransaction(task: (txn: MemoryDb) => Promise<void>): Promise<void> {
    const previous = this.exclusiveLock;
    let release!: () => void;
    this.exclusiveLock = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;

    const snap = {
      hunter: { ...this.hunter },
      requirements: structuredClone(this.requirements),
      trials: structuredClone(this.trials),
      advancements: structuredClone(this.advancements),
      nextTrialId: this.nextTrialId,
      nextAdvancementId: this.nextAdvancementId,
    };

    try {
      await task(this);
    } catch (error) {
      this.hunter = snap.hunter;
      this.requirements = snap.requirements;
      this.trials = snap.trials;
      this.advancements = snap.advancements;
      this.nextTrialId = snap.nextTrialId;
      this.nextAdvancementId = snap.nextAdvancementId;
      throw error;
    } finally {
      release();
    }
  }

  async withExclusiveTransactionAsync(task: (txn: MemoryDb) => Promise<void>): Promise<void> {
    await this.runTransaction(task);
  }

  async withTransactionAsync(task: () => Promise<void>): Promise<void> {
    await this.runTransaction(async () => {
      await task();
    });
  }
}

function dbOf(memory: MemoryDb) {
  return memory as unknown as Parameters<typeof submitRankTrial>[0];
}

// 1. XP threshold calculation
assert(xpRequiredForLevel(1) === 150, 'L1 = 150');
assert(xpRequiredForLevel(2) === 200, 'L2 = 200');
assert(xpRequiredForLevel(5) === 350, 'L5 = 350');

// 2. XP overflow / multi level-up
{
  const multi = applyXpGain(1, 0, 150 + 200 + 50);
  assert(multi.level === 3 && multi.xp === 50 && multi.levelsGained === 2, 'multi level-up');
}

// 3. Level-up does not change rank (applyXpGain contract + engine ladder)
{
  const before = applyXpGain(2, 100, 500);
  assert(before.level > 2, 'levels gained');
  assert(getNextRank('E') === 'D', 'next rank E→D');
  assert(isImmediateNextRank('E', 'D'), 'immediate next');
  assert(!isImmediateNextRank('E', 'C'), 'skip blocked helper');
  assert(getRankLadder().join('') === 'EDCBAS', 'ladder order');
}

assert(
  validateRankRequirementInput({
    minLevel: 3,
    trialType: 'reps',
    benchmarkValue: 10,
    benchmarkUnit: 'push-ups',
    instructions: 'Do ten careful push-ups',
  }).ok === true,
  'valid reps requirement'
);
assert(
  validateRankRequirementInput({
    minLevel: 3,
    trialType: 'reps',
    benchmarkValue: RANK_BENCHMARK_LIMITS.repsMax + 1,
    benchmarkUnit: 'push-ups',
    instructions: 'Too many',
  }).ok === false,
  'excessive reps rejected'
);

async function run(): Promise<void> {
  // 4–5. Below level cannot submit; at level becomes eligible
  {
    const memory = new MemoryDb();
    memory.seedDefaults();
    memory.hunter = { rank: 'E', level: 2, xp: 10, gold: 50 };

    const blocked = await submitRankTrial(dbOf(memory), { note: 'ready' });
    assert(blocked.ok === false && blocked.code === 'not_eligible', 'below level blocked');

    const snapLocked = await getRankProgressSnapshot(dbOf(memory));
    assert(!('ok' in snapLocked && snapLocked.ok === false), 'snapshot ok');
    if (!('ok' in snapLocked)) {
      assert(snapLocked.trialUiStatus === 'locked', 'locked before level');
    }

    memory.hunter.level = 3;
    const snapEligible = await getRankProgressSnapshot(dbOf(memory));
    if (!('ok' in snapEligible)) {
      assert(snapEligible.trialUiStatus === 'eligible', 'eligible at required level');
    }
  }

  // 6. Trial submission does not award quest rewards (xp/gold unchanged)
  {
    const memory = new MemoryDb();
    memory.seedDefaults();
    memory.hunter = { rank: 'E', level: 3, xp: 40, gold: 50 };
    const submitted = await submitRankTrial(dbOf(memory), { note: 'Did 10 push-ups' });
    assert(submitted.ok === true, 'submit ok');
    assert(memory.hunter.xp === 40 && memory.hunter.gold === 50, 'no rewards on trial submit');
    assert(memory.hunter.rank === 'E', 'rank unchanged on submit');
    assert(memory.hunter.level === 3, 'level unchanged on submit');
  }

  // 7–8. Reject does not advance; approve advances exactly one rank
  {
    const memory = new MemoryDb();
    memory.seedDefaults();
    memory.hunter = { rank: 'E', level: 3, xp: 0, gold: 50 };
    const submitted = await submitRankTrial(dbOf(memory), {});
    assert(submitted.ok === true, 'submit for reject path');
    if (!submitted.ok) return;

    const rejected = await rejectRankTrial(dbOf(memory), submitted.trialId, 'Form was rushed');
    assert(rejected.ok === true, 'reject ok');
    assert(memory.hunter.rank === 'E', 'reject keeps rank');
    assert(memory.trials[0].status === 'rejected', 'trial rejected');

    // 11. Retry after rejection
    const retry = await submitRankTrial(dbOf(memory), { note: 'Retry carefully' });
    assert(retry.ok === true, 'retry after reject');
    if (!retry.ok) return;

    const approved = await approveRankTrial(dbOf(memory), retry.trialId);
    assert(approved.ok === true && approved.kind === 'approved', 'approve ok');
    if (approved.ok) {
      assert(approved.fromRank === 'E' && approved.toRank === 'D', 'advanced one step');
    }
    assert(memory.hunter.rank === 'D', 'rank is D');
    assert(
      (memory.hunter as { title?: string }).title === getTitleForRank('D'),
      'title updates to Fighter'
    );
    assert(memory.advancements.length === 1, 'advancement history recorded');
  }

  // 9. Duplicate approval cannot advance twice
  {
    const memory = new MemoryDb();
    memory.seedDefaults();
    memory.hunter = { rank: 'E', level: 3, xp: 0, gold: 50 };
    const submitted = await submitRankTrial(dbOf(memory), {});
    assert(submitted.ok === true, 'submit for dup approve');
    if (!submitted.ok) return;
    const first = await approveRankTrial(dbOf(memory), submitted.trialId);
    assert(first.ok === true, 'first approve');
    const second = await approveRankTrial(dbOf(memory), submitted.trialId);
    assert(second.ok === false, 'duplicate approve blocked');
    assert(memory.hunter.rank === 'D', 'still only D');
    assert(memory.advancements.length === 1, 'one advancement only');
  }

  // 10. Rank skipping prevented (cannot approve E→C while at E via crafted trial)
  {
    const memory = new MemoryDb();
    memory.seedDefaults();
    memory.hunter = { rank: 'E', level: 99, xp: 0, gold: 50 };
    memory.trials.push({
      id: 99,
      from_rank: 'E',
      to_rank: 'C',
      status: 'awaiting_approval',
      note: null,
      result_value: null,
      submitted_at: 'x',
      resolved_at: null,
      rejection_reason: null,
      requirement_trial_type: 'duration',
      requirement_min_level: 5,
      requirement_benchmark_value: 30,
      requirement_benchmark_unit: 'seconds',
      requirement_instructions: 'skip attempt',
      requirement_quest_template_id: null,
    });
    memory.nextTrialId = 100;
    const skipped = await approveRankTrial(dbOf(memory), 99);
    assert(skipped.ok === false && skipped.code === 'rank_skip_blocked', 'skip blocked');
    assert(memory.hunter.rank === 'E', 'rank unchanged after skip attempt');
  }

  // Duplicate pending submit blocked
  {
    const memory = new MemoryDb();
    memory.seedDefaults();
    memory.hunter = { rank: 'E', level: 3, xp: 0, gold: 50 };
    await submitRankTrial(dbOf(memory), {});
    const dup = await submitRankTrial(dbOf(memory), {});
    assert(dup.ok === false && dup.code === 'trial_already_pending', 'duplicate submit blocked');
  }

  // Snapshot at submit + requirement edit invalidates pending
  {
    const memory = new MemoryDb();
    memory.seedDefaults();
    memory.hunter = { rank: 'E', level: 3, xp: 0, gold: 50 };
    const submitted = await submitRankTrial(dbOf(memory), { note: 'snap' });
    assert(submitted.ok === true, 'submit for snapshot');
    const trial = memory.trials[0];
    assert(trial.requirement_trial_type === 'reps', 'snapshotted type');
    assert(trial.requirement_benchmark_value === 10, 'snapshotted value');
    assert(trial.requirement_instructions === 'Do 10 push-ups', 'snapshotted instructions');

    const updated = await updateRankRequirement(dbOf(memory), 'D', {
      minLevel: 4,
      trialType: 'reps',
      benchmarkValue: 15,
      benchmarkUnit: 'push-ups',
      instructions: 'Complete 15 careful push-ups (knees OK).',
    });
    assert(updated.ok === true, 'edit requirement ok');
    if (updated.ok) {
      assert(updated.invalidatedPendingCount === 1, 'pending invalidated on edit');
    }
    assert(memory.trials[0].status === 'rejected', 'pending rejected after edit');
    assert(
      memory.trials[0].rejection_reason === REQUIREMENT_CHANGED_REJECTION_REASON,
      'edit rejection reason set'
    );
    assert(memory.trials[0].requirement_benchmark_value === 10, 'snapshot preserved after edit');
    assert(memory.hunter.rank === 'E', 'edit does not change hunter rank');

    // Cannot approve the invalidated trial.
    const staleApprove = await approveRankTrial(dbOf(memory), memory.trials[0].id);
    assert(staleApprove.ok === false, 'invalidated trial cannot be approved');
  }

  // Stale trial after hunter already advanced cannot promote again
  {
    const memory = new MemoryDb();
    memory.seedDefaults();
    memory.hunter = { rank: 'D', level: 10, xp: 0, gold: 50 };
    memory.trials.push({
      id: 50,
      from_rank: 'E',
      to_rank: 'D',
      status: 'awaiting_approval',
      note: null,
      result_value: null,
      submitted_at: 'x',
      resolved_at: null,
      rejection_reason: null,
      requirement_trial_type: 'reps',
      requirement_min_level: 3,
      requirement_benchmark_value: 10,
      requirement_benchmark_unit: 'push-ups',
      requirement_instructions: 'old',
      requirement_quest_template_id: null,
    });
    const stale = await approveRankTrial(dbOf(memory), 50);
    assert(stale.ok === false && stale.code === 'approval_not_allowed', 'stale from_rank blocked');
    assert(memory.hunter.rank === 'D', 'stale approve leaves rank');
    assert(memory.advancements.length === 0, 'no duplicate advancement');
  }

  // Concurrent-style double approve (serialized exclusive txn)
  {
    const memory = new MemoryDb();
    memory.seedDefaults();
    memory.hunter = { rank: 'E', level: 3, xp: 0, gold: 50 };
    const submitted = await submitRankTrial(dbOf(memory), {});
    assert(submitted.ok === true, 'submit for concurrent');
    if (!submitted.ok) return;
    const [a, b] = await Promise.all([
      approveRankTrial(dbOf(memory), submitted.trialId),
      approveRankTrial(dbOf(memory), submitted.trialId),
    ]);
    const wins = [a, b].filter((r) => r.ok).length;
    const losses = [a, b].filter((r) => !r.ok).length;
    assert(wins === 1 && losses === 1, 'exactly one concurrent approve wins');
    assert(memory.hunter.rank === 'D', 'concurrent ends at D');
    assert(memory.advancements.length === 1, 'one advancement under concurrency');
  }

  // S cannot advance
  {
    const memory = new MemoryDb();
    memory.seedDefaults();
    memory.hunter = { rank: 'S', level: 99, xp: 0, gold: 50 };
    const maxed = await submitRankTrial(dbOf(memory), {});
    assert(maxed.ok === false && maxed.code === 'max_rank', 'S blocked from submit');
    const snap = await getRankProgressSnapshot(dbOf(memory));
    assert(!('ok' in snap) && snap.trialUiStatus === 'max', 'S shows max');
  }

  // Invalid stored rank fails safely without rewrite
  {
    const memory = new MemoryDb();
    memory.seedDefaults();
    memory.hunter = { rank: 'Z' as Rank, level: 5, xp: 10, gold: 50 };
    const snap = await getRankProgressSnapshot(dbOf(memory));
    assert('ok' in snap && snap.ok === false, 'invalid rank snapshot error');
    assert(memory.hunter.rank === ('Z' as Rank), 'invalid rank not rewritten');
    const submit = await submitRankTrial(dbOf(memory), {});
    assert(submit.ok === false, 'invalid rank cannot submit');
  }

  // 12. Existing XP/level/rank survive requirement update (no rewrite)
  {
    const memory = new MemoryDb();
    memory.seedDefaults();
    memory.hunter = { rank: 'D', level: 7, xp: 88, gold: 120 };
    const updated = await updateRankRequirement(dbOf(memory), 'C', {
      minLevel: 6,
      trialType: 'duration',
      benchmarkValue: 25,
      benchmarkUnit: 'seconds',
      instructions: 'Hold a calm plank for 25 seconds.',
    });
    assert(updated.ok === true, 'requirement update ok');
    assert(memory.hunter.rank === 'D', 'rank preserved');
    assert(memory.hunter.level === 7 && memory.hunter.xp === 88, 'level/xp preserved');
  }

  // Quest type requires existing template
  {
    const memory = new MemoryDb();
    memory.seedDefaults();
    const bad = await updateRankRequirement(dbOf(memory), 'B', {
      minLevel: 8,
      trialType: 'quest',
      benchmarkValue: null,
      benchmarkUnit: '',
      instructions: 'Finish the linked quest, then ask your parent to review.',
      questTemplateId: 999,
    });
    assert(bad.ok === false && bad.code === 'invalid_benchmark', 'missing quest template rejected');
    const good = await updateRankRequirement(dbOf(memory), 'B', {
      minLevel: 8,
      trialType: 'quest',
      benchmarkValue: null,
      benchmarkUnit: '',
      instructions: 'Finish the linked quest, then ask your parent to review.',
      questTemplateId: 1,
    });
    assert(good.ok === true, 'valid quest template accepted');
  }

  // 13. Quest progression helpers still untouched (smoke)
  {
    const afterQuests = applyXpGain(1, 140, 20);
    assert(afterQuests.level === 2 && afterQuests.xp === 10, 'quest XP path unchanged');
  }

  console.log('PASS: rank progression, trials, eligibility, and XP/rank separation checks');
}

void run();
