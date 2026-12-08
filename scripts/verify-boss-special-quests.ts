/**
 * Phase 6 — Boss Battles & Special Quests verification.
 * Run: bun scripts/verify-boss-special-quests.ts
 */
import {
  approveBoss,
  completeBossObjective,
  createBossConfig,
  deriveBossLifecycle,
  ensureWeeklyBossState,
  expireElapsedBosses,
  listWeeklyBossHistory,
  rejectBoss,
  updateBossConfig,
} from '../src/game/boss-engine';
import {
  approveSpecialQuestAttempt,
  completeSpecialQuestAttempt,
  createSpecialQuest,
  listAvailableSpecialQuests,
  rejectSpecialQuestAttempt,
  setSpecialQuestActive,
  startSpecialQuestAttempt,
  updateSpecialQuest,
} from '../src/game/special-quest-engine';
import {
  addLocalDays,
  getLocalDateString,
  startOfLocalWeek,
} from '../src/utils/local-date';

function assert(condition: boolean, message: string): void {
  if (!condition) {
    console.error(`FAIL: ${message}`);
    process.exit(1);
  }
}

type BossConfigRow = {
  id: number;
  week_start: string;
  title: string;
  description: string;
  icon: string | null;
  start_date: string;
  end_date: string;
  xp: number;
  gold: number;
  stat_rewards: string;
  requires_approval: number;
  active: number;
  created_at: string;
  updated_at: string;
};

type BossObjectiveRow = {
  id: number;
  boss_config_id: number;
  sort_order: number;
  title: string;
  description: string;
  objective_type: string;
  quest_template_id: number | null;
  benchmark_value: number | null;
  benchmark_unit: string;
  target_count: number;
};

type WeeklyBossRow = {
  id: number;
  week_start: string;
  title: string;
  description: string | null;
  icon: string | null;
  target: number;
  xp: number;
  gold: number;
  status: string;
  start_date: string | null;
  end_date: string | null;
  stat_rewards: string | null;
  requires_approval: number | null;
  proof_uri: string | null;
  submitted_at: string | null;
  rejection_reason: string | null;
  rewards_claimed: number | null;
  completed_at: string | null;
  boss_config_id: number | null;
};

type ProgressRow = {
  id: number;
  boss_id: number;
  objective_id: number | null;
  sort_order: number;
  title: string;
  description: string;
  objective_type: string;
  quest_template_id: number | null;
  benchmark_value: number | null;
  benchmark_unit: string;
  target_count: number;
  status: string;
  progress_value: number;
  proof_uri: string | null;
  submitted_at: string | null;
  completed_at: string | null;
  rejection_reason: string | null;
};

type SpecialQuestRow = {
  id: number;
  title: string;
  description: string;
  start_date: string | null;
  end_date: string | null;
  xp: number;
  gold: number;
  stat_rewards: string;
  proof_type: string;
  requires_approval: number;
  max_completions: number;
  active: number;
  created_at: string;
  updated_at: string;
};

type AttemptRow = {
  id: number;
  special_quest_id: number;
  title: string;
  description: string;
  xp: number;
  gold: number;
  stat_rewards: string;
  proof_type: string;
  requires_approval: number;
  status: string;
  proof_uri: string | null;
  submitted_at: string | null;
  completed_at: string | null;
  rejection_reason: string | null;
  rewards_claimed: number;
  created_at: string;
};

class MemoryDb {
  hunter = { level: 1, xp: 0, gold: 50 };
  stats = { str: 1, agi: 1, vit: 1, intel: 1, discipline: 1 };
  bossConfigs: BossConfigRow[] = [];
  bossObjectives: BossObjectiveRow[] = [];
  weeklyBosses: WeeklyBossRow[] = [];
  progress: ProgressRow[] = [];
  specialQuests: SpecialQuestRow[] = [];
  attempts: AttemptRow[] = [];
  questInstances: { template_id: number; date: string; status: string }[] = [];
  nextIds = {
    config: 1,
    objective: 1,
    boss: 1,
    progress: 1,
    special: 1,
    attempt: 1,
  };
  private lock: Promise<void> = Promise.resolve();

  snapshot() {
    return {
      hunter: { ...this.hunter },
      stats: { ...this.stats },
      bossConfigs: this.bossConfigs.map((r) => ({ ...r })),
      bossObjectives: this.bossObjectives.map((r) => ({ ...r })),
      weeklyBosses: this.weeklyBosses.map((r) => ({ ...r })),
      progress: this.progress.map((r) => ({ ...r })),
      specialQuests: this.specialQuests.map((r) => ({ ...r })),
      attempts: this.attempts.map((r) => ({ ...r })),
      questInstances: this.questInstances.map((r) => ({ ...r })),
      nextIds: { ...this.nextIds },
    };
  }

  restore(snap: ReturnType<MemoryDb['snapshot']>) {
    this.hunter = snap.hunter;
    this.stats = snap.stats;
    this.bossConfigs = snap.bossConfigs;
    this.bossObjectives = snap.bossObjectives;
    this.weeklyBosses = snap.weeklyBosses;
    this.progress = snap.progress;
    this.specialQuests = snap.specialQuests;
    this.attempts = snap.attempts;
    this.questInstances = snap.questInstances;
    this.nextIds = snap.nextIds;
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

  async withTransactionAsync(task: () => Promise<void>) {
    await this.withExclusiveTransactionAsync(async () => {
      await task();
    });
  }

  async getFirstAsync<T>(source: string, ...params: unknown[]): Promise<T | null> {
    const sql = source.replace(/\s+/g, ' ').trim();

    if (sql.includes('FROM hunter WHERE id = 1')) {
      return { level: this.hunter.level, xp: this.hunter.xp, gold: this.hunter.gold } as T;
    }
    if (sql.includes('FROM stats WHERE hunter_id = 1')) {
      return { ...this.stats } as T;
    }
    if (sql.includes('FROM boss_config WHERE week_start = ?') && sql.includes('active = 1')) {
      const week = String(params[0]);
      const row = this.bossConfigs.find((c) => c.week_start === week && c.active === 1);
      return (row as T) ?? null;
    }
    if (sql.includes('FROM boss_config WHERE week_start = ? AND id != ?')) {
      const week = String(params[0]);
      const id = Number(params[1]);
      const row = this.bossConfigs.find((c) => c.week_start === week && c.id !== id);
      return row ? ({ id: row.id } as T) : null;
    }
    if (sql.includes('FROM boss_config WHERE week_start = ?')) {
      const week = String(params[0]);
      const row = this.bossConfigs.find((c) => c.week_start === week);
      return row ? ({ id: row.id } as T) : null;
    }
    if (sql.includes('FROM boss_config WHERE id = ?')) {
      const id = Number(params[0]);
      return (this.bossConfigs.find((c) => c.id === id) as T) ?? null;
    }
    if (sql.includes('FROM weekly_boss WHERE week_start = ?')) {
      const week = String(params[0]);
      const row = this.weeklyBosses.find((b) => b.week_start === week);
      return (row as T) ?? null;
    }
    if (sql.includes('FROM weekly_boss WHERE id = ?') || (sql.includes('FROM weekly_boss') && sql.includes('WHERE id = ?'))) {
      const id = Number(params[0]);
      return (this.weeklyBosses.find((b) => b.id === id) as T) ?? null;
    }
    if (sql.includes('FROM weekly_boss') && sql.includes('end_date >= ?')) {
      const today = String(params[0]);
      const row = this.weeklyBosses
        .filter((b) => (b.end_date ?? b.week_start) >= today)
        .sort((a, b) => a.week_start.localeCompare(b.week_start))[0];
      return (row as T) ?? null;
    }
    if (sql.includes('FROM boss_objective_progress WHERE id = ?')) {
      const id = Number(params[0]);
      return (this.progress.find((p) => p.id === id) as T) ?? null;
    }
    if (sql.includes('FROM special_quest WHERE id = ?')) {
      const id = Number(params[0]);
      return (this.specialQuests.find((q) => q.id === id) as T) ?? null;
    }
    if (sql.includes('FROM special_quest_attempt') && sql.includes("status = 'pending'")) {
      const questId = Number(params[0]);
      const row = [...this.attempts]
        .reverse()
        .find((a) => a.special_quest_id === questId && a.status === 'pending');
      return row ? ({ id: row.id } as T) : null;
    }
    if (sql.includes('FROM special_quest_attempt WHERE id = ?')) {
      const id = Number(params[0]);
      return (this.attempts.find((a) => a.id === id) as T) ?? null;
    }
    if (sql.includes('COUNT(*) AS total FROM special_quest_attempt')) {
      const questId = Number(params[0]);
      const total = this.attempts.filter(
        (a) =>
          a.special_quest_id === questId &&
          (a.status === 'completed' || a.status === 'approved')
      ).length;
      return { total } as T;
    }
    if (sql.includes('COUNT(*) AS total FROM quest_instance')) {
      const templateId = Number(params[0]);
      const start = String(params[1]);
      const end = String(params[2]);
      const total = this.questInstances.filter(
        (q) =>
          q.template_id === templateId &&
          q.date >= start &&
          q.date <= end &&
          (q.status === 'completed' || q.status === 'approved')
      ).length;
      return { total } as T;
    }

    throw new Error(`Unsupported getFirstAsync: ${sql}`);
  }

  async getAllAsync<T>(source: string, ...params: unknown[]): Promise<T[]> {
    const sql = source.replace(/\s+/g, ' ').trim();
    if (sql.includes('FROM boss_config') && sql.includes('ORDER BY week_start DESC')) {
      return [...this.bossConfigs].sort((a, b) => b.week_start.localeCompare(a.week_start)) as T[];
    }
    if (sql.includes('FROM boss_objective') && sql.includes('boss_config_id = ?')) {
      const id = Number(params[0]);
      return this.bossObjectives
        .filter((o) => o.boss_config_id === id)
        .sort((a, b) => a.sort_order - b.sort_order || a.id - b.id) as T[];
    }
    if (sql.includes('FROM boss_objective_progress') && sql.includes('boss_id = ?')) {
      const id = Number(params[0]);
      return this.progress
        .filter((p) => p.boss_id === id)
        .sort((a, b) => a.sort_order - b.sort_order || a.id - b.id) as T[];
    }
    if (sql.includes('FROM weekly_boss') && sql.includes('ORDER BY week_start DESC')) {
      return [...this.weeklyBosses].sort((a, b) => b.week_start.localeCompare(a.week_start)) as T[];
    }
    if (sql.includes('FROM special_quest') && sql.includes('ORDER BY active DESC')) {
      return [...this.specialQuests].sort((a, b) => b.active - a.active || b.id - a.id) as T[];
    }
    if (sql.includes('FROM special_quest_attempt') && sql.includes("awaiting_approval")) {
      return this.attempts.filter((a) => a.status === 'awaiting_approval') as T[];
    }
    if (sql.includes('FROM special_quest_attempt') && sql.includes('ORDER BY id DESC')) {
      return [...this.attempts].sort((a, b) => b.id - a.id) as T[];
    }
    if (sql.includes('FROM weekly_boss') && sql.includes("awaiting_approval")) {
      return this.weeklyBosses
        .filter((b) => b.status === 'awaiting_approval')
        .map((b) => ({
          id: b.id,
          title: b.title,
          week_start: b.week_start,
          xp: b.xp,
          gold: b.gold,
          submitted_at: b.submitted_at,
        })) as T[];
    }
    throw new Error(`Unsupported getAllAsync: ${sql}`);
  }

  async runAsync(source: string, ...params: unknown[]) {
    const sql = source.replace(/\s+/g, ' ').trim();

    if (sql.startsWith('INSERT INTO boss_config')) {
      const id = this.nextIds.config++;
      this.bossConfigs.push({
        id,
        week_start: String(params[0]),
        title: String(params[1]),
        description: String(params[2]),
        icon: params[3] == null ? null : String(params[3]),
        start_date: String(params[4]),
        end_date: String(params[5]),
        xp: Number(params[6]),
        gold: Number(params[7]),
        stat_rewards: String(params[8]),
        requires_approval: Number(params[9]),
        active: Number(params[10]),
        created_at: String(params[11]),
        updated_at: String(params[12]),
      });
      return { changes: 1, lastInsertRowId: id };
    }

    if (
      sql.startsWith('INSERT INTO boss_objective ') ||
      sql.startsWith('INSERT INTO boss_objective\n') ||
      sql.startsWith('INSERT INTO boss_objective(')
    ) {
      const id = this.nextIds.objective++;
      this.bossObjectives.push({
        id,
        boss_config_id: Number(params[0]),
        sort_order: Number(params[1]),
        title: String(params[2]),
        description: String(params[3]),
        objective_type: String(params[4]),
        quest_template_id: params[5] == null ? null : Number(params[5]),
        benchmark_value: params[6] == null ? null : Number(params[6]),
        benchmark_unit: String(params[7]),
        target_count: Number(params[8]),
      });
      return { changes: 1, lastInsertRowId: id };
    }

    if (sql.startsWith('UPDATE boss_config')) {
      const id = Number(params[12]);
      const row = this.bossConfigs.find((c) => c.id === id);
      if (!row) return { changes: 0, lastInsertRowId: 0 };
      row.week_start = String(params[0]);
      row.title = String(params[1]);
      row.description = String(params[2]);
      row.icon = params[3] == null ? null : String(params[3]);
      row.start_date = String(params[4]);
      row.end_date = String(params[5]);
      row.xp = Number(params[6]);
      row.gold = Number(params[7]);
      row.stat_rewards = String(params[8]);
      row.requires_approval = Number(params[9]);
      row.active = Number(params[10]);
      row.updated_at = String(params[11]);
      return { changes: 1, lastInsertRowId: id };
    }

    if (sql.startsWith('DELETE FROM boss_objective WHERE boss_config_id = ?')) {
      const id = Number(params[0]);
      this.bossObjectives = this.bossObjectives.filter((o) => o.boss_config_id !== id);
      return { changes: 1, lastInsertRowId: 0 };
    }

    if (sql.startsWith('INSERT INTO weekly_boss')) {
      // Params: week_start, title, target, xp, gold, description, icon,
      // start_date, end_date, stat_rewards, requires_approval, boss_config_id
      // status='pending' and rewards_claimed=0 are SQL literals.
      const week = String(params[0]);
      if (this.weeklyBosses.some((b) => b.week_start === week)) {
        throw new Error('UNIQUE constraint failed: weekly_boss.week_start');
      }
      const id = this.nextIds.boss++;
      this.weeklyBosses.push({
        id,
        week_start: week,
        title: String(params[1]),
        target: Number(params[2]),
        xp: Number(params[3]),
        gold: Number(params[4]),
        status: 'pending',
        description: String(params[5]),
        icon: params[6] == null ? null : String(params[6]),
        start_date: String(params[7]),
        end_date: String(params[8]),
        stat_rewards: String(params[9]),
        requires_approval: Number(params[10]),
        rewards_claimed: 0,
        boss_config_id: Number(params[11]),
        proof_uri: null,
        submitted_at: null,
        rejection_reason: null,
        completed_at: null,
      });
      return { changes: 1, lastInsertRowId: id };
    }

    if (sql.startsWith('INSERT INTO boss_objective_progress')) {
      const id = this.nextIds.progress++;
      this.progress.push({
        id,
        boss_id: Number(params[0]),
        objective_id: params[1] == null ? null : Number(params[1]),
        sort_order: Number(params[2]),
        title: String(params[3]),
        description: String(params[4]),
        objective_type: String(params[5]),
        quest_template_id: params[6] == null ? null : Number(params[6]),
        benchmark_value: params[7] == null ? null : Number(params[7]),
        benchmark_unit: String(params[8]),
        target_count: Number(params[9]),
        status: 'pending',
        progress_value: 0,
        proof_uri: null,
        submitted_at: null,
        completed_at: null,
        rejection_reason: null,
      });
      return { changes: 1, lastInsertRowId: id };
    }

    if (sql.includes('UPDATE boss_objective_progress') && sql.includes("status = 'completed'")) {
      // sync quest template path OR complete path
      if (sql.includes('progress_value = ?') && sql.includes('CASE WHEN')) {
        const id = Number(params[4]);
        const row = this.progress.find((p) => p.id === id && p.status === 'pending');
        if (!row) return { changes: 0, lastInsertRowId: 0 };
        row.progress_value = Number(params[0]);
        if (Number(params[1]) === 1) {
          row.status = 'completed';
          row.completed_at = row.completed_at ?? String(params[3]);
        }
        return { changes: 1, lastInsertRowId: id };
      }
      const id = Number(params[3]);
      const row = this.progress.find((p) => p.id === id && p.status === 'pending');
      if (!row) return { changes: 0, lastInsertRowId: 0 };
      row.progress_value = Number(params[0]);
      row.proof_uri = params[1] == null ? row.proof_uri : String(params[1]);
      row.completed_at = String(params[2]);
      row.status = 'completed';
      row.rejection_reason = null;
      return { changes: 1, lastInsertRowId: id };
    }

    if (sql.includes('UPDATE weekly_boss SET status = \'active\'') && sql.includes("status = 'pending'")) {
      const id = Number(params[0]);
      const row = this.weeklyBosses.find((b) => b.id === id && b.status === 'pending');
      if (!row) return { changes: 0, lastInsertRowId: 0 };
      row.status = 'active';
      return { changes: 1, lastInsertRowId: id };
    }

    if (sql.includes("SET status = 'awaiting_approval', submitted_at = ?") && sql.includes('weekly_boss')) {
      const id = Number(params[1]);
      const row = this.weeklyBosses.find((b) => b.id === id && (b.rewards_claimed ?? 0) === 0);
      if (!row || ['awaiting_approval', 'completed', 'approved', 'defeated', 'expired'].includes(row.status)) {
        return { changes: 0, lastInsertRowId: 0 };
      }
      row.status = 'awaiting_approval';
      row.submitted_at = String(params[0]);
      return { changes: 1, lastInsertRowId: id };
    }

    if (sql.includes('SET status = ?') && sql.includes('rewards_claimed = 1') && sql.includes('weekly_boss')) {
      const id = Number(params[2]);
      const row = this.weeklyBosses.find((b) => b.id === id && (b.rewards_claimed ?? 0) === 0);
      if (!row) return { changes: 0, lastInsertRowId: 0 };
      row.status = String(params[0]);
      row.rewards_claimed = 1;
      row.completed_at = row.completed_at ?? String(params[1]);
      return { changes: 1, lastInsertRowId: id };
    }

    if (sql.includes("SET status = 'active', rejection_reason = ?") && sql.includes('weekly_boss')) {
      const id = Number(params[1]);
      const row = this.weeklyBosses.find(
        (b) => b.id === id && b.status === 'awaiting_approval' && (b.rewards_claimed ?? 0) === 0
      );
      if (!row) return { changes: 0, lastInsertRowId: 0 };
      row.status = 'active';
      row.rejection_reason = params[0] == null ? null : String(params[0]);
      row.submitted_at = null;
      return { changes: 1, lastInsertRowId: id };
    }

    if (sql.includes("SET status = 'expired'") && sql.includes('weekly_boss')) {
      const today = String(params[0]);
      let changes = 0;
      for (const row of this.weeklyBosses) {
        if (
          (row.rewards_claimed ?? 0) === 0 &&
          !['completed', 'approved', 'defeated', 'expired', 'awaiting_approval'].includes(row.status) &&
          row.end_date != null &&
          row.end_date < today
        ) {
          row.status = 'expired';
          changes += 1;
        }
      }
      return { changes, lastInsertRowId: 0 };
    }

    if (sql.includes('UPDATE hunter') && sql.includes('SET level = ?')) {
      this.hunter.level = Number(params[0]);
      this.hunter.xp = Number(params[1]);
      this.hunter.gold = Number(params[2]);
      return { changes: 1, lastInsertRowId: 1 };
    }

    if (sql.includes('UPDATE stats') && sql.includes('SET str = ?')) {
      this.stats.str = Number(params[0]);
      this.stats.agi = Number(params[1]);
      this.stats.vit = Number(params[2]);
      this.stats.intel = Number(params[3]);
      this.stats.discipline = Number(params[4]);
      return { changes: 1, lastInsertRowId: 1 };
    }

    if (sql.startsWith('INSERT INTO special_quest_attempt')) {
      const id = this.nextIds.attempt++;
      this.attempts.push({
        id,
        special_quest_id: Number(params[0]),
        title: String(params[1]),
        description: String(params[2]),
        xp: Number(params[3]),
        gold: Number(params[4]),
        stat_rewards: String(params[5]),
        proof_type: String(params[6]),
        requires_approval: Number(params[7]),
        status: 'pending',
        proof_uri: null,
        submitted_at: null,
        completed_at: null,
        rejection_reason: null,
        rewards_claimed: 0,
        created_at: String(params[8]),
      });
      return { changes: 1, lastInsertRowId: id };
    }

    if (
      sql.startsWith('INSERT INTO special_quest ') ||
      sql.startsWith('INSERT INTO special_quest(')
    ) {
      const id = this.nextIds.special++;
      this.specialQuests.push({
        id,
        title: String(params[0]),
        description: String(params[1]),
        start_date: params[2] == null ? null : String(params[2]),
        end_date: params[3] == null ? null : String(params[3]),
        xp: Number(params[4]),
        gold: Number(params[5]),
        stat_rewards: String(params[6]),
        proof_type: String(params[7]),
        requires_approval: Number(params[8]),
        max_completions: Number(params[9]),
        active: Number(params[10]),
        created_at: String(params[11]),
        updated_at: String(params[12]),
      });
      return { changes: 1, lastInsertRowId: id };
    }

    if (sql.startsWith('UPDATE special_quest ') && sql.includes('SET title = ?')) {
      const id = Number(params[12]);
      const row = this.specialQuests.find((q) => q.id === id);
      if (!row) return { changes: 0, lastInsertRowId: 0 };
      row.title = String(params[0]);
      row.description = String(params[1]);
      row.start_date = params[2] == null ? null : String(params[2]);
      row.end_date = params[3] == null ? null : String(params[3]);
      row.xp = Number(params[4]);
      row.gold = Number(params[5]);
      row.stat_rewards = String(params[6]);
      row.proof_type = String(params[7]);
      row.requires_approval = Number(params[8]);
      row.max_completions = Number(params[9]);
      row.active = Number(params[10]);
      row.updated_at = String(params[11]);
      return { changes: 1, lastInsertRowId: id };
    }

    if (sql.startsWith('UPDATE special_quest SET active = ?')) {
      const id = Number(params[2]);
      const row = this.specialQuests.find((q) => q.id === id);
      if (!row) return { changes: 0, lastInsertRowId: 0 };
      row.active = Number(params[0]);
      row.updated_at = String(params[1]);
      return { changes: 1, lastInsertRowId: id };
    }

    // Reject: return awaiting_approval → pending and clear proof (check before submit matcher).
    if (
      sql.includes('UPDATE special_quest_attempt') &&
      sql.includes("SET status = 'pending'") &&
      sql.includes('proof_uri = NULL')
    ) {
      const id = Number(params[1]);
      const row = this.attempts.find(
        (a) => a.id === id && a.status === 'awaiting_approval' && a.rewards_claimed === 0
      );
      if (!row) return { changes: 0, lastInsertRowId: 0 };
      row.status = 'pending';
      row.proof_uri = null;
      row.submitted_at = null;
      row.rejection_reason = params[0] == null ? null : String(params[0]);
      return { changes: 1, lastInsertRowId: id };
    }

    if (
      sql.includes('UPDATE special_quest_attempt') &&
      sql.includes("SET status = 'awaiting_approval'") &&
      sql.includes('proof_uri = ?')
    ) {
      const id = Number(params[2]);
      const row = this.attempts.find((a) => a.id === id && a.status === 'pending');
      if (!row) return { changes: 0, lastInsertRowId: 0 };
      row.status = 'awaiting_approval';
      row.proof_uri = String(params[0]);
      row.submitted_at = String(params[1]);
      row.rejection_reason = null;
      return { changes: 1, lastInsertRowId: id };
    }

    if (
      sql.includes('UPDATE special_quest_attempt') &&
      sql.includes("SET status = 'awaiting_approval'") &&
      sql.includes('submitted_at = ?') &&
      !sql.includes('proof_uri = ?')
    ) {
      const id = Number(params[1]);
      const row = this.attempts.find((a) => a.id === id && a.status === 'pending');
      if (!row) return { changes: 0, lastInsertRowId: 0 };
      row.status = 'awaiting_approval';
      row.submitted_at = String(params[0]);
      row.rejection_reason = null;
      return { changes: 1, lastInsertRowId: id };
    }

    if (sql.includes('UPDATE special_quest_attempt') && sql.includes('rewards_claimed = 1')) {
      const id = Number(params[2]);
      const row = this.attempts.find((a) => a.id === id && a.rewards_claimed === 0);
      if (!row) return { changes: 0, lastInsertRowId: 0 };
      row.status = String(params[0]);
      row.rewards_claimed = 1;
      row.completed_at = row.completed_at ?? String(params[1]);
      return { changes: 1, lastInsertRowId: id };
    }

    throw new Error(`Unsupported runAsync: ${sql}`);
  }
}

async function main() {
  const today = getLocalDateString();
  const weekStart = startOfLocalWeek(today);
  const db = new MemoryDb() as unknown as Parameters<typeof createBossConfig>[0];
  const memory = db as unknown as MemoryDb;

  // 1. Boss creation and activation
  const created = await createBossConfig(db, {
    weekStart,
    title: 'Iron Week',
    description: 'Clear all objectives',
    xp: 80,
    gold: 25,
    statRewards: JSON.stringify({ str: 1 }),
    requiresApproval: false,
    objectives: [
      {
        title: 'Custom push day',
        objectiveType: 'custom',
      },
      {
        title: 'Hit 20 pushups',
        objectiveType: 'benchmark',
        benchmarkValue: 20,
        benchmarkUnit: 'reps',
      },
    ],
  });
  assert(created.ok === true, 'boss config created');
  const configId = created.ok ? created.configId : 0;

  const current = await ensureWeeklyBossState(db, today);
  assert(current != null, 'boss instance materialized');
  assert(current?.lifecycle === 'active' || current?.lifecycle === 'upcoming', 'boss active/upcoming');
  assert(current?.objectivesTotal === 2, 'two objectives snapshotted');

  // 5. Duplicate boss prevention
  const dup = await createBossConfig(db, {
    weekStart,
    title: 'Dup',
    xp: 10,
    gold: 1,
    objectives: [{ title: 'x', objectiveType: 'custom' }],
  });
  assert(dup.ok === false && dup.code === 'duplicate_week', 'duplicate week blocked');

  // 2. Objective tracking
  const firstObjective = current!.objectives[0];
  const obj1 = await completeBossObjective(db, firstObjective.id);
  assert(obj1.ok === true, 'first objective completed');
  const afterOne = await ensureWeeklyBossState(db, today);
  assert(afterOne?.objectivesCompleted === 1, 'progress 1/2');
  assert(afterOne?.progressPercent === 50, 'progress percent 50');

  // 3. Full boss completion + 6. reward exactly once
  const goldBefore = memory.hunter.gold;
  const xpBefore = memory.hunter.xp;
  const second = afterOne!.objectives.find((o) => o.status === 'pending')!;
  const obj2 = await completeBossObjective(db, second.id, { resultValue: 25 });
  assert(obj2.ok === true, 'second objective completed');
  assert(obj2.ok && obj2.kind === 'boss_completed', 'boss completed with rewards');
  assert(memory.hunter.gold === goldBefore + 25, 'gold awarded once');
  assert(memory.hunter.xp === xpBefore + 80, 'xp awarded once');
  assert(memory.stats.str === 2, 'stat reward applied');

  const finished = await ensureWeeklyBossState(db, today);
  assert(finished?.rewardsClaimed === true, 'rewards_claimed set');
  assert(finished?.lifecycle === 'completed', 'lifecycle completed');

  // Duplicate payout blocked
  const replay = await completeBossObjective(db, firstObjective.id);
  assert(replay.ok === false, 'cannot recomplete cleared objective');

  // 7. Parent approval path
  const nextWeek = addLocalDays(weekStart, 7);
  const approvalBoss = await createBossConfig(db, {
    weekStart: nextWeek,
    title: 'Approval Boss',
    startDate: nextWeek,
    endDate: addLocalDays(nextWeek, 6),
    xp: 50,
    gold: 10,
    requiresApproval: true,
    objectives: [{ title: 'Do the thing', objectiveType: 'custom' }],
  });
  assert(approvalBoss.ok === true, 'approval boss created');
  const approvalState = await ensureWeeklyBossState(db, nextWeek);
  assert(approvalState != null, 'approval boss instance');
  const goldMid = memory.hunter.gold;
  const clear = await completeBossObjective(
    db,
    approvalState!.objectives[0].id,
    {},
    nextWeek
  );
  assert(clear.ok === true && clear.kind === 'awaiting_approval', 'boss awaits approval');
  assert(memory.hunter.gold === goldMid, 'no reward before approval');

  const approved = await approveBoss(db, approvalState!.id);
  assert(approved.ok === true, 'boss approved');
  assert(memory.hunter.gold === goldMid + 10, 'reward on approval');
  const approvedAgain = await approveBoss(db, approvalState!.id);
  assert(approvedAgain.ok === false, 'second approval blocked');

  // Rejection path does not award
  const week3 = addLocalDays(weekStart, 14);
  await createBossConfig(db, {
    weekStart: week3,
    title: 'Reject Boss',
    startDate: week3,
    endDate: addLocalDays(week3, 6),
    xp: 30,
    gold: 5,
    requiresApproval: true,
    objectives: [{ title: 'Try', objectiveType: 'custom' }],
  });
  const rejectState = await ensureWeeklyBossState(db, week3);
  await completeBossObjective(db, rejectState!.objectives[0].id, {}, week3);
  const goldReject = memory.hunter.gold;
  const rejected = await rejectBoss(db, rejectState!.id, 'Not enough effort');
  assert(rejected.ok === true, 'boss rejected');
  assert(memory.hunter.gold === goldReject, 'reject awards nothing');

  // 4. Incomplete + expired boss (no reward clawback)
  const oldWeek = addLocalDays(weekStart, -14);
  memory.weeklyBosses.push({
    id: memory.nextIds.boss++,
    week_start: oldWeek,
    title: 'Missed Boss',
    description: '',
    icon: null,
    target: 1,
    xp: 100,
    gold: 100,
    status: 'pending',
    start_date: oldWeek,
    end_date: addLocalDays(oldWeek, 6),
    stat_rewards: '{}',
    requires_approval: 0,
    proof_uri: null,
    submitted_at: null,
    rejection_reason: null,
    rewards_claimed: 0,
    completed_at: null,
    boss_config_id: null,
  });
  const goldExpire = memory.hunter.gold;
  await expireElapsedBosses(db, today);
  const expired = memory.weeklyBosses.find((b) => b.week_start === oldWeek);
  assert(expired?.status === 'expired', 'incomplete boss expired');
  assert(memory.hunter.gold === goldExpire, 'expiry does not remove rewards');
  assert(
    deriveBossLifecycle({
      startDate: oldWeek,
      endDate: addLocalDays(oldWeek, 6),
      status: 'expired',
      rewardsClaimed: false,
    }, today) === 'expired',
    'lifecycle expired'
  );

  // 8. Special quest create/edit/deactivate
  const special = await createSpecialQuest(db, {
    title: 'Weekend Raid',
    description: 'One-time special',
    startDate: today,
    endDate: addLocalDays(today, 2),
    xp: 40,
    gold: 12,
    proofType: 'none',
    maxCompletions: 1,
  });
  assert(special.ok === true, 'special created');
  const specialId = special.ok ? special.questId : 0;

  const edited = await updateSpecialQuest(db, specialId, {
    title: 'Weekend Raid v2',
    description: 'Edited copy',
    startDate: today,
    endDate: addLocalDays(today, 2),
    xp: 45,
    gold: 15,
    proofType: 'none',
    maxCompletions: 1,
  });
  assert(edited.ok === true, 'special edited');

  // 9. Special completion
  const available = await listAvailableSpecialQuests(db, today);
  assert(available.some((q) => q.id === specialId), 'special available');
  const started = await startSpecialQuestAttempt(db, specialId, today);
  assert(started.ok === true, 'special attempt started');
  const goldSpecial = memory.hunter.gold;
  const completed = await completeSpecialQuestAttempt(db, started.ok ? started.attemptId : 0, {}, today);
  assert(completed.ok === true && completed.kind === 'completed', 'special completed');
  assert(memory.hunter.gold === goldSpecial + 15, 'special gold awarded from pre-start edit');
  assert(memory.attempts[0].title === 'Weekend Raid v2', 'attempt uses current title at start');

  // 11. Duplicate completion cannot award twice
  const again = await startSpecialQuestAttempt(db, specialId, today);
  assert(again.ok === false && again.code === 'limit_reached', 'one-time limit blocks new attempt');

  // 12. Historical records survive edits
  const historicalXp = memory.attempts[0].xp;
  await updateSpecialQuest(db, specialId, {
    title: 'Changed Later',
    xp: 999,
    gold: 999,
    startDate: today,
    endDate: addLocalDays(today, 2),
    maxCompletions: 1,
  });
  assert(memory.attempts[0].xp === historicalXp, 'attempt snapshot survives edit');
  assert(memory.attempts[0].title === 'Weekend Raid v2', 'attempt title snapshot intact');

  // Proof + approval special
  const proofSpecial = await createSpecialQuest(db, {
    title: 'Photo Challenge',
    xp: 20,
    gold: 5,
    proofType: 'photo',
    startDate: today,
    endDate: addLocalDays(today, 1),
    maxCompletions: 1,
  });
  assert(proofSpecial.ok === true, 'proof special created');
  const proofId = proofSpecial.ok ? proofSpecial.questId : 0;
  const proofStart = await startSpecialQuestAttempt(db, proofId, today);
  const missing = await completeSpecialQuestAttempt(
    db,
    proofStart.ok ? proofStart.attemptId : 0,
    {},
    today
  );
  assert(missing.ok === false && missing.code === 'proof_missing', 'proof required');
  const proofSubmit = await completeSpecialQuestAttempt(
    db,
    proofStart.ok ? proofStart.attemptId : 0,
    { proofSubmission: 'file://proof.jpg' },
    today
  );
  assert(proofSubmit.ok === true && proofSubmit.kind === 'awaiting_approval', 'proof awaits approval');
  const goldProof = memory.hunter.gold;
  const proofApprove = await approveSpecialQuestAttempt(
    db,
    proofStart.ok ? proofStart.attemptId : 0
  );
  assert(proofApprove.ok === true, 'proof special approved');
  assert(memory.hunter.gold === goldProof + 5, 'proof special rewarded once');
  const proofApprove2 = await approveSpecialQuestAttempt(
    db,
    proofStart.ok ? proofStart.attemptId : 0
  );
  assert(proofApprove2.ok === false, 'duplicate special approval blocked');

  // 10. Expired special cannot be newly completed
  const expiredSpecial = await createSpecialQuest(db, {
    title: 'Old Event',
    xp: 10,
    gold: 3,
    startDate: addLocalDays(today, -10),
    endDate: addLocalDays(today, -3),
    maxCompletions: 1,
  });
  assert(expiredSpecial.ok === true, 'expired special created');
  const expiredId = expiredSpecial.ok ? expiredSpecial.questId : 0;
  const expiredStart = await startSpecialQuestAttempt(db, expiredId, today);
  assert(expiredStart.ok === false && expiredStart.code === 'expired', 'cannot start expired special');

  // Deactivate
  const deactivated = await setSpecialQuestActive(db, specialId, false);
  assert(deactivated.ok === true && deactivated.active === false, 'special deactivated');
  const availAfter = await listAvailableSpecialQuests(db, today);
  assert(!availAfter.some((q) => q.id === specialId), 'deactivated special not available');

  // Config edit leaves materialized progress intact
  const progressBefore = memory.progress.length;
  await updateBossConfig(db, configId, {
    weekStart,
    title: 'Iron Week Renamed',
    xp: 80,
    gold: 25,
    objectives: [{ title: 'Brand new objective', objectiveType: 'custom' }],
  });
  assert(memory.progress.length === progressBefore, 'historical objective progress intact');
  assert(
    memory.progress.some((p) => p.title === 'Custom push day'),
    'old progress titles remain'
  );

  const history = await listWeeklyBossHistory(db, today);
  assert(history.length >= 2, 'boss history retained');

  // 13. Daily economy untouched markers (no quest_instance pollution from specials/bosses)
  assert(memory.questInstances.length === 0, 'boss/special did not write quest_instance');

  // --- Safety audit extras ---

  // Rematerialize must not duplicate boss or objectives
  const bossesBefore = memory.weeklyBosses.length;
  const progressCountBefore = memory.progress.length;
  await ensureWeeklyBossState(db, today);
  await ensureWeeklyBossState(db, today);
  assert(memory.weeklyBosses.length === bossesBefore, 'rematerialize does not duplicate bosses');
  assert(memory.progress.length === progressCountBefore, 'rematerialize does not duplicate objectives');

  // Awaiting-approval survives end_date; lifecycle must not silently flip to expired
  const pendingApprovalBoss = memory.weeklyBosses.find((b) => b.title === 'Reject Boss');
  assert(pendingApprovalBoss != null, 'reject-path boss still present');
  if (pendingApprovalBoss) {
    // Re-submit to awaiting_approval after earlier reject
    const rejectProgress = memory.progress.find((p) => p.boss_id === pendingApprovalBoss.id);
    if (rejectProgress && rejectProgress.status === 'pending') {
      await completeBossObjective(db, rejectProgress.id, {}, week3);
    } else if (pendingApprovalBoss.status !== 'awaiting_approval') {
      pendingApprovalBoss.status = 'awaiting_approval';
      pendingApprovalBoss.rewards_claimed = 0;
    }
    const pastEnd = addLocalDays(pendingApprovalBoss.end_date ?? week3, 1);
    await expireElapsedBosses(db, pastEnd);
    assert(
      pendingApprovalBoss.status === 'awaiting_approval',
      'expiry preserves awaiting_approval status'
    );
    assert(
      deriveBossLifecycle(
        {
          startDate: pendingApprovalBoss.start_date ?? week3,
          endDate: pendingApprovalBoss.end_date ?? addLocalDays(week3, 6),
          status: 'awaiting_approval',
          rewardsClaimed: false,
        },
        pastEnd
      ) === 'awaiting_approval',
      'lifecycle stays awaiting_approval past end_date'
    );
  }

  // Special: submitted proof still approvable after template end_date
  const lateProof = await createSpecialQuest(db, {
    title: 'Late Review',
    xp: 8,
    gold: 2,
    proofType: 'note',
    startDate: today,
    endDate: today,
    maxCompletions: 1,
  });
  assert(lateProof.ok === true, 'late-review special created');
  const lateId = lateProof.ok ? lateProof.questId : 0;
  const lateStart = await startSpecialQuestAttempt(db, lateId, today);
  assert(lateStart.ok === true, 'late-review attempt started');
  const lateSubmit = await completeSpecialQuestAttempt(
    db,
    lateStart.ok ? lateStart.attemptId : 0,
    { proofSubmission: 'done today' },
    today
  );
  assert(lateSubmit.ok === true && lateSubmit.kind === 'awaiting_approval', 'submitted before expiry');
  const afterEnd = addLocalDays(today, 1);
  const cannotStart = await startSpecialQuestAttempt(db, lateId, afterEnd);
  assert(cannotStart.ok === false, 'no new attempts after expiry');
  const goldLate = memory.hunter.gold;
  const lateApprove = await approveSpecialQuestAttempt(
    db,
    lateStart.ok ? lateStart.attemptId : 0
  );
  assert(lateApprove.ok === true, 'submitted proof approvable after expiry');
  assert(memory.hunter.gold === goldLate + 2, 'post-expiry approval pays once');

  // Rejection clears stale proof for retry
  const retrySpecial = await createSpecialQuest(db, {
    title: 'Retry Proof',
    xp: 6,
    gold: 1,
    proofType: 'photo',
    startDate: today,
    endDate: addLocalDays(today, 3),
    maxCompletions: 1,
  });
  assert(retrySpecial.ok === true, 'retry special created');
  const retryId = retrySpecial.ok ? retrySpecial.questId : 0;
  const retryStart = await startSpecialQuestAttempt(db, retryId, today);
  await completeSpecialQuestAttempt(
    db,
    retryStart.ok ? retryStart.attemptId : 0,
    { proofSubmission: 'file://stale.jpg' },
    today
  );
  const rejectedProof = await rejectSpecialQuestAttempt(
    db,
    retryStart.ok ? retryStart.attemptId : 0,
    'Blurry'
  );
  assert(rejectedProof.ok === true, 'special rejection ok');
  const retryAttempt = memory.attempts.find(
    (a) => a.id === (retryStart.ok ? retryStart.attemptId : -1)
  );
  assert(retryAttempt?.status === 'pending', 'rejected attempt returns to pending');
  assert(retryAttempt?.proof_uri == null, 'stale proof cleared on reject');

  // Benchmark cannot complete without meeting threshold
  const benchWeek = addLocalDays(weekStart, 21);
  await createBossConfig(db, {
    weekStart: benchWeek,
    title: 'Bench Boss',
    startDate: benchWeek,
    endDate: addLocalDays(benchWeek, 6),
    xp: 10,
    gold: 1,
    objectives: [
      {
        title: 'Need 50',
        objectiveType: 'benchmark',
        benchmarkValue: 50,
        benchmarkUnit: 'reps',
      },
    ],
  });
  const benchBoss = await ensureWeeklyBossState(db, benchWeek);
  const low = await completeBossObjective(
    db,
    benchBoss!.objectives[0].id,
    { resultValue: 20 },
    benchWeek
  );
  assert(low.ok === false && low.code === 'benchmark_not_met', 'benchmark gate enforced');

  console.log('PASS: boss battles & special quests verification');
}

void main();
