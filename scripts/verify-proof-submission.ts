/**
 * Phase 4 proof submission / parent review verification.
 * Run: bun scripts/verify-proof-submission.ts
 *
 * Covers engine + validation rules with an in-memory SQLite-shaped adapter.
 * Does NOT exercise device media pickers / camera / file copy — those need a
 * physical device or simulator manual check.
 */
import {
  extensionForProofMedia,
  isUriUnderProofRoot,
  PROOF_LIMITS,
  validateProofMediaMeta,
  validateProofNote,
} from '../src/game/proof-limits';
import { approveQuest, completeQuest, rejectQuest } from '../src/game/quest-engine';
import { evaluateDayOutcome, computeStreakFromOutcomes } from '../src/game/daily-outcome';
import type { ProofType, QuestStatus } from '../src/types/hunter';

function assert(condition: boolean, message: string): void {
  if (!condition) {
    console.error(`FAIL: ${message}`);
    process.exit(1);
  }
}

type QuestTemplate = {
  id: number;
  title: string;
  xp: number;
  gold: number;
  timer_seconds: number | null;
  proof_type: ProofType;
  stat_rewards: string;
};

type QuestInstance = {
  id: number;
  template_id: number;
  date: string;
  status: QuestStatus;
  proof_uri: string | null;
  completed_at: string | null;
  submitted_at: string | null;
  rejection_reason: string | null;
};

type Hunter = {
  level: number;
  xp: number;
  gold: number;
  streak: number;
  longest_streak: number;
};

type Stats = {
  str: number;
  agi: number;
  vit: number;
  intel: number;
  discipline: number;
};

type Outcome = {
  date: string;
  outcome: 'success' | 'failed' | 'rest';
  shield_applied: number;
  updated_at: string;
};

class MemoryDb {
  templates: QuestTemplate[] = [];
  instances: QuestInstance[] = [];
  hunter: Hunter = { level: 1, xp: 0, gold: 50, streak: 0, longest_streak: 0 };
  stats: Stats = { str: 1, agi: 1, vit: 1, intel: 1, discipline: 1 };
  outcomes: Outcome[] = [];
  private nextTemplateId = 1;
  private nextInstanceId = 1;
  private exclusiveLock: Promise<void> = Promise.resolve();

  seedTemplate(partial: Partial<QuestTemplate> & Pick<QuestTemplate, 'proof_type'>): number {
    const id = this.nextTemplateId++;
    this.templates.push({
      id,
      title: partial.title ?? `Quest ${id}`,
      xp: partial.xp ?? 20,
      gold: partial.gold ?? 5,
      timer_seconds: partial.timer_seconds ?? null,
      proof_type: partial.proof_type,
      stat_rewards: partial.stat_rewards ?? JSON.stringify({ str: 1 }),
    });
    return id;
  }

  seedInstance(
    templateId: number,
    partial: Partial<QuestInstance> = {}
  ): number {
    const id = this.nextInstanceId++;
    this.instances.push({
      id,
      template_id: templateId,
      date: partial.date ?? '2026-05-10',
      status: partial.status ?? 'pending',
      proof_uri: partial.proof_uri ?? null,
      completed_at: partial.completed_at ?? null,
      submitted_at: partial.submitted_at ?? null,
      rejection_reason: partial.rejection_reason ?? null,
    });
    return id;
  }

  async getFirstAsync<T>(source: string, ...params: unknown[]): Promise<T | null> {
    const sql = source.replace(/\s+/g, ' ').trim();

    if (sql.includes('FROM quest_instance qi') && sql.includes('WHERE qi.id = ?')) {
      const id = Number(params[0]);
      const qi = this.instances.find((row) => row.id === id);
      if (!qi) return null;
      const qt = this.templates.find((row) => row.id === qi.template_id);
      if (!qt) return null;
      return {
        id: qi.id,
        date: qi.date,
        status: qi.status,
        proof_uri: qi.proof_uri,
        submitted_at: qi.submitted_at,
        rejection_reason: qi.rejection_reason,
        title: qt.title,
        xp: qt.xp,
        gold: qt.gold,
        timer_seconds: qt.timer_seconds,
        proof_type: qt.proof_type,
        stat_rewards: qt.stat_rewards,
      } as T;
    }

    if (sql.includes('FROM hunter WHERE id = 1')) {
      if (sql.includes('SELECT streak, longest_streak')) {
        return {
          streak: this.hunter.streak,
          longest_streak: this.hunter.longest_streak,
        } as T;
      }
      return { level: this.hunter.level, xp: this.hunter.xp, gold: this.hunter.gold } as T;
    }

    if (sql.includes('FROM stats WHERE hunter_id = 1')) {
      return { ...this.stats } as T;
    }

    if (sql.includes('FROM daily_outcome WHERE date = ?')) {
      const date = String(params[0]);
      const row = this.outcomes.find((o) => o.date === date);
      return (row as T) ?? null;
    }

    throw new Error(`Unsupported getFirstAsync: ${sql}`);
  }

  async getAllAsync<T>(source: string, ...params: unknown[]): Promise<T[]> {
    const sql = source.replace(/\s+/g, ' ').trim();

    if (sql.includes('FROM quest_instance WHERE date = ?')) {
      const date = String(params[0]);
      return this.instances
        .filter((row) => row.date === date)
        .map((row) => ({
          id: row.id,
          status: row.status,
          proof_uri: row.proof_uri,
        })) as T[];
    }

    if (sql.includes('FROM daily_outcome')) {
      return [...this.outcomes].sort((a, b) => a.date.localeCompare(b.date)) as T[];
    }

    throw new Error(`Unsupported getAllAsync: ${sql}`);
  }

  async runAsync(source: string, ...params: unknown[]) {
    const sql = source.replace(/\s+/g, ' ').trim();

    if (
      sql.includes("SET status = 'awaiting_approval'") &&
      sql.includes('proof_uri = ?') &&
      sql.includes('submitted_at = ?')
    ) {
      const proof = String(params[0]);
      const submittedAt = String(params[1]);
      const id = Number(params[2]);
      const row = this.instances.find((i) => i.id === id && i.status === 'pending');
      if (!row) return { changes: 0, lastInsertRowId: 0 };
      row.status = 'awaiting_approval';
      row.proof_uri = proof;
      row.submitted_at = submittedAt;
      row.rejection_reason = null;
      return { changes: 1, lastInsertRowId: 0 };
    }

    if (sql.includes("SET status = 'completed', completed_at = ?")) {
      const completedAt = String(params[0]);
      const id = Number(params[1]);
      const row = this.instances.find((i) => i.id === id && i.status === 'pending');
      if (!row) return { changes: 0, lastInsertRowId: 0 };
      row.status = 'completed';
      row.completed_at = completedAt;
      return { changes: 1, lastInsertRowId: 0 };
    }

    if (
      sql.includes("SET status = 'approved', completed_at = ?") &&
      sql.includes("status = 'awaiting_approval'")
    ) {
      const completedAt = String(params[0]);
      const id = Number(params[1]);
      const row = this.instances.find(
        (i) => i.id === id && i.status === 'awaiting_approval'
      );
      if (!row) return { changes: 0, lastInsertRowId: 0 };
      row.status = 'approved';
      row.completed_at = completedAt;
      return { changes: 1, lastInsertRowId: 0 };
    }

    if (
      sql.includes("SET status = 'pending'") &&
      sql.includes('proof_uri = NULL') &&
      sql.includes('submitted_at = NULL')
    ) {
      const reason = params[0] == null ? null : String(params[0]);
      const id = Number(params[1]);
      const row = this.instances.find(
        (i) => i.id === id && i.status === 'awaiting_approval'
      );
      if (!row) return { changes: 0, lastInsertRowId: 0 };
      row.status = 'pending';
      row.proof_uri = null;
      row.submitted_at = null;
      row.rejection_reason = reason;
      return { changes: 1, lastInsertRowId: 0 };
    }

    if (sql.startsWith('UPDATE hunter') && sql.includes('SET level = ?, xp = ?, gold = ?')) {
      this.hunter.level = Number(params[0]);
      this.hunter.xp = Number(params[1]);
      this.hunter.gold = Number(params[2]);
      return { changes: 1, lastInsertRowId: 0 };
    }

    if (sql.startsWith('UPDATE stats')) {
      this.stats.str = Number(params[0]);
      this.stats.agi = Number(params[1]);
      this.stats.vit = Number(params[2]);
      this.stats.intel = Number(params[3]);
      this.stats.discipline = Number(params[4]);
      return { changes: 1, lastInsertRowId: 0 };
    }

    if (sql.startsWith('UPDATE hunter') && sql.includes('SET streak = ?, longest_streak = ?')) {
      this.hunter.streak = Number(params[0]);
      this.hunter.longest_streak = Number(params[1]);
      return { changes: 1, lastInsertRowId: 0 };
    }

    if (sql.includes('INSERT INTO daily_outcome')) {
      const date = String(params[0]);
      const outcome = String(params[1]) as Outcome['outcome'];
      const shield = Number(params[2]);
      const updatedAt = String(params[3] ?? new Date().toISOString());
      const existing = this.outcomes.find((o) => o.date === date);
      if (existing) {
        existing.outcome = outcome;
        existing.shield_applied = shield;
        existing.updated_at = updatedAt;
      } else {
        this.outcomes.push({
          date,
          outcome,
          shield_applied: shield,
          updated_at: updatedAt,
        });
      }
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
      templates: structuredClone(this.templates),
      instances: structuredClone(this.instances),
      hunter: { ...this.hunter },
      stats: { ...this.stats },
      outcomes: structuredClone(this.outcomes),
      nextTemplateId: this.nextTemplateId,
      nextInstanceId: this.nextInstanceId,
    };

    try {
      await task(this);
    } catch (error) {
      this.templates = snap.templates;
      this.instances = snap.instances;
      this.hunter = snap.hunter;
      this.stats = snap.stats;
      this.outcomes = snap.outcomes;
      this.nextTemplateId = snap.nextTemplateId;
      this.nextInstanceId = snap.nextInstanceId;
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
  return memory as unknown as Parameters<typeof completeQuest>[0];
}

// --- Pure validators / limits documentation checks ---
assert(PROOF_LIMITS.photoMaxBytes === 10 * 1024 * 1024, 'photo limit 10MB');
assert(PROOF_LIMITS.videoMaxBytes === 50 * 1024 * 1024, 'video limit 50MB');
assert(PROOF_LIMITS.videoMaxDurationMs === 60_000, 'video duration 60s');
assert(PROOF_LIMITS.noteMaxChars === 2000, 'note max 2000');

assert(validateProofNote('').ok === false, 'empty note rejected');
assert(validateProofNote('   ').ok === false, 'blank note rejected');
assert(validateProofNote('Done!').ok === true, 'note accepted');
assert(validateProofNote('x'.repeat(2001)).ok === false, 'note too long rejected');

assert(
  validateProofMediaMeta({ kind: 'photo', fileSize: 1000, mimeType: 'image/jpeg' }).ok === true,
  'photo meta ok'
);
assert(
  validateProofMediaMeta({ kind: 'photo', fileSize: PROOF_LIMITS.photoMaxBytes + 1 }).ok ===
    false,
  'photo too large'
);
assert(
  validateProofMediaMeta({
    kind: 'video',
    fileSize: 1000,
    durationMs: 61_000,
    mimeType: 'video/mp4',
  }).ok === false,
  'video too long'
);
assert(
  validateProofMediaMeta({
    kind: 'video',
    fileSize: 1000,
    durationMs: 30_000,
    mimeType: 'video/mp4',
  }).ok === true,
  'video meta ok'
);
assert(extensionForProofMedia({ kind: 'photo', fileName: 'a.PNG' }) === 'png', 'ext from name');
assert(extensionForProofMedia({ kind: 'video', mimeType: 'video/quicktime' }) === 'mov', 'ext mov');

// --- URI ownership / note-vs-file safety (pure, no native FS) ---
{
  const root = 'file:///data/Documents/venture-proofs/';
  assert(
    isUriUnderProofRoot('file:///data/Documents/venture-proofs/1/photo-1.jpg', root) === true,
    'owned proof uri accepted'
  );
  assert(
    isUriUnderProofRoot('I finished my bed carefully.', root) === false,
    'note text is not a filesystem uri'
  );
  assert(
    isUriUnderProofRoot('https://evil.example/photo.jpg', root) === false,
    'http uri rejected'
  );
  assert(
    isUriUnderProofRoot('file:///data/Documents/venture-proofs/../secrets/pin.txt', root) ===
      false,
    'path traversal rejected'
  );
  assert(
    isUriUnderProofRoot('file:///data/Documents/venture-proofs-evil/x.jpg', root) === false,
    'sibling prefix rejected'
  );
  assert(
    isUriUnderProofRoot('file:///tmp/cache/picker.jpg', root) === false,
    'external/temp uri rejected'
  );
  assert(isUriUnderProofRoot(root, root) === false, 'root directory itself rejected');
}

async function run(): Promise<void> {
  // 1–3. Photo / video / note proof submission
  {
    for (const kind of ['photo', 'video', 'note'] as const) {
      const memory = new MemoryDb();
      const templateId = memory.seedTemplate({ proof_type: kind, xp: 20, gold: 5 });
      const questId = memory.seedInstance(templateId);
      const beforeXp = memory.hunter.xp;
      const beforeGold = memory.hunter.gold;

      const proof =
        kind === 'note'
          ? 'I finished the chore carefully.'
          : `file:///docs/venture-proofs/${questId}/${kind}-1.${kind === 'photo' ? 'jpg' : 'mp4'}`;

      const result = await completeQuest(dbOf(memory), questId, {
        proofSubmission: proof,
      });
      assert(result.ok === true && result.kind === 'awaiting_approval', `${kind} submit ok`);
      if (result.ok && result.kind === 'awaiting_approval') {
        assert(result.proofUri === proof, `${kind} proof stored`);
      }
      const row = memory.instances.find((i) => i.id === questId)!;
      assert(row.status === 'awaiting_approval', `${kind} status awaiting`);
      assert(row.proof_uri === proof, `${kind} proof_uri persisted`);
      assert(row.submitted_at != null, `${kind} submitted_at set`);
      assert(memory.hunter.xp === beforeXp, `${kind} submit awards no XP`);
      assert(memory.hunter.gold === beforeGold, `${kind} submit awards no Gold`);
    }
  }

  // 4. Empty proof rejection
  {
    const memory = new MemoryDb();
    const templateId = memory.seedTemplate({ proof_type: 'photo' });
    const questId = memory.seedInstance(templateId);
    const missing = await completeQuest(dbOf(memory), questId, { proofSubmission: '   ' });
    assert(missing.ok === false && missing.code === 'proof_missing', 'empty proof rejected');
    assert(memory.instances[0].status === 'pending', 'empty proof leaves pending');
  }

  // 5–6. Submission gives no rewards; approval awards exactly once
  {
    const memory = new MemoryDb();
    const templateId = memory.seedTemplate({
      proof_type: 'note',
      xp: 20,
      gold: 5,
      stat_rewards: JSON.stringify({ discipline: 1 }),
    });
    const questId = memory.seedInstance(templateId);

    const submitted = await completeQuest(dbOf(memory), questId, {
      proofSubmission: 'All done.',
    });
    assert(submitted.ok === true, 'submit ok');
    assert(memory.hunter.xp === 0 && memory.hunter.gold === 50, 'no rewards on submit');
    assert(memory.stats.discipline === 1, 'stats unchanged on submit');

    const approved = await approveQuest(dbOf(memory), questId);
    assert(approved.ok === true && approved.kind === 'approved', 'approve ok');
    if (approved.ok) {
      assert(approved.rewards.xp === 20 && approved.rewards.gold === 5, 'rewards match template');
    }
    assert(memory.hunter.xp === 20 && memory.hunter.gold === 55, 'rewards applied once');
    assert(memory.stats.discipline === 2, 'stat awarded once');
    assert(memory.instances[0].status === 'approved', 'status approved');
    assert(
      memory.instances[0].proof_uri === 'All done.',
      'approval preserves submitted proof for later viewing'
    );
    assert(memory.instances[0].submitted_at != null, 'approval preserves submitted_at');

    const dup = await approveQuest(dbOf(memory), questId);
    assert(dup.ok === false && dup.code === 'approval_not_allowed', 'duplicate approve blocked');
    assert(memory.hunter.xp === 20 && memory.hunter.gold === 55, 'no double reward');
  }

  // 7–9. Rejection gives no rewards; retry with new proof; old proof not reused
  {
    const memory = new MemoryDb();
    const templateId = memory.seedTemplate({ proof_type: 'photo', xp: 15, gold: 4 });
    const questId = memory.seedInstance(templateId);
    const oldProof = 'file:///docs/venture-proofs/1/photo-old.jpg';

    await completeQuest(dbOf(memory), questId, { proofSubmission: oldProof });
    const rejected = await rejectQuest(dbOf(memory), questId, {
      reason: 'Photo too blurry',
    });
    assert(rejected.ok === true && rejected.kind === 'rejected', 'reject ok');
    if (rejected.ok) {
      assert(rejected.proofUri === null, 'reject clears proofUri in result');
    }
    assert(memory.hunter.xp === 0 && memory.hunter.gold === 50, 'reject awards nothing');
    assert(memory.instances[0].status === 'pending', 'reject returns pending');
    assert(memory.instances[0].proof_uri === null, 'old proof cleared');
    assert(memory.instances[0].submitted_at === null, 'submitted_at cleared');
    assert(memory.instances[0].rejection_reason === 'Photo too blurry', 'reason stored');

    const newProof = 'file:///docs/venture-proofs/1/photo-new.jpg';
    const retry = await completeQuest(dbOf(memory), questId, { proofSubmission: newProof });
    assert(retry.ok === true && retry.kind === 'awaiting_approval', 'retry submit ok');
    assert(memory.instances[0].proof_uri === newProof, 'new proof stored');
    assert(memory.instances[0].proof_uri !== oldProof, 'old proof not reused');
    assert(memory.instances[0].rejection_reason === null, 'rejection reason cleared on retry');
  }

  // 10. Duplicate submission / approval protection
  {
    const memory = new MemoryDb();
    const templateId = memory.seedTemplate({ proof_type: 'note' });
    const questId = memory.seedInstance(templateId);
    await completeQuest(dbOf(memory), questId, { proofSubmission: 'First' });
    const second = await completeQuest(dbOf(memory), questId, { proofSubmission: 'Second' });
    assert(second.ok === false && second.code === 'not_pending', 'duplicate submit blocked');
    assert(memory.instances[0].proof_uri === 'First', 'first proof kept');
  }

  // 11. Missing media handling (engine still allows parent review of stored URI/text)
  {
    const memory = new MemoryDb();
    const templateId = memory.seedTemplate({ proof_type: 'photo' });
    const questId = memory.seedInstance(templateId, {
      status: 'awaiting_approval',
      proof_uri: 'file:///docs/venture-proofs/missing/gone.jpg',
      submitted_at: '2026-05-10T12:00:00.000Z',
    });
    // Parent can still approve even if file is gone — URI is just metadata.
    const approved = await approveQuest(dbOf(memory), questId);
    assert(approved.ok === true, 'approve with missing media uri still works');
    assert(memory.instances[0].status === 'approved', 'approved despite missing file');
  }

  // 12. Non-proof quests still complete normally
  {
    const memory = new MemoryDb();
    const templateId = memory.seedTemplate({
      proof_type: 'none',
      xp: 20,
      gold: 5,
      stat_rewards: JSON.stringify({ str: 1 }),
    });
    const questId = memory.seedInstance(templateId);
    const result = await completeQuest(dbOf(memory), questId, {});
    assert(result.ok === true && result.kind === 'completed', 'ordinary complete ok');
    assert(memory.hunter.xp === 20 && memory.hunter.gold === 55, 'ordinary rewards');
    assert(memory.stats.str === 2, 'ordinary stats');
    assert(memory.instances[0].status === 'completed', 'ordinary status');
  }

  // 13. Historical daily outcome + streak with late approval
  {
    const memory = new MemoryDb();
    const t1 = memory.seedTemplate({ proof_type: 'none', xp: 10, gold: 1 });
    const t2 = memory.seedTemplate({ proof_type: 'note', xp: 10, gold: 1 });
    memory.seedInstance(t1, {
      date: '2026-05-09',
      status: 'completed',
      completed_at: '2026-05-09T10:00:00.000Z',
    });
    const proofQuest = memory.seedInstance(t2, {
      date: '2026-05-09',
      status: 'awaiting_approval',
      proof_uri: 'Late note proof',
      submitted_at: '2026-05-09T18:00:00.000Z',
    });
    memory.outcomes.push({
      date: '2026-05-09',
      outcome: 'failed',
      shield_applied: 0,
      updated_at: '2026-05-10T00:00:00.000Z',
    });
    memory.outcomes.push({
      date: '2026-05-08',
      outcome: 'success',
      shield_applied: 0,
      updated_at: 'x',
    });

    // Before approval: day still failed (awaiting blocks success).
    assert(
      evaluateDayOutcome({
        isRestDay: false,
        statuses: ['completed', 'awaiting_approval'],
      }) === 'failed',
      'awaiting blocks day success'
    );

    const approved = await approveQuest(dbOf(memory), proofQuest);
    assert(approved.ok === true, 'late approve ok');
    const day = memory.outcomes.find((o) => o.date === '2026-05-09');
    assert(day?.outcome === 'success', 'late approval flips historical day to success');

    const streaks = computeStreakFromOutcomes(
      memory.outcomes.map((o) => ({
        date: o.date,
        outcome: o.outcome,
        shieldApplied: o.shield_applied === 1,
      }))
    );
    assert(streaks.streak >= 1, 'streak recomputed after late approval');
  }

  console.log(
    'PASS: proof submission engine, validation, approval/rejection, and streak checks'
  );
  console.log(
    'NOTE: Device media picker / camera / FileSystem copy were not exercised in this script.'
  );
}

void run();
