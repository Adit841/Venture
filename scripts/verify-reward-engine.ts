/**
 * Phase 3 reward request / Gold economy verification.
 * Run: bun scripts/verify-reward-engine.ts
 */
import {
  createReward,
  parseRewardGoldCost,
  parseRewardTitle,
  requestReward,
  resolveRewardRequest,
  updateReward,
} from '../src/game/reward-engine';

function assert(condition: boolean, message: string): void {
  if (!condition) {
    console.error(`FAIL: ${message}`);
    process.exit(1);
  }
}

type Reward = {
  id: number;
  title: string;
  gold_cost: number;
  active: number;
};

type RewardRequest = {
  id: number;
  reward_id: number;
  status: string;
  created_at: string;
  gold_cost: number;
  reward_title: string;
  resolved_at: string | null;
};

type Hunter = { gold: number };

class MemoryDb {
  hunter: Hunter = { gold: 100 };
  rewards: Reward[] = [];
  requests: RewardRequest[] = [];
  private nextRewardId = 1;
  private nextRequestId = 1;
  private exclusiveLock: Promise<void> = Promise.resolve();

  async getFirstAsync<T>(source: string, ...params: unknown[]): Promise<T | null> {
    const sql = source.replace(/\s+/g, ' ').trim();

    if (sql.includes('FROM reward WHERE id = ?')) {
      const id = Number(params[0]);
      const row = this.rewards.find((r) => r.id === id);
      return (row as T) ?? null;
    }

    if (sql.includes('FROM reward_request') && sql.includes('WHERE id = ?')) {
      const id = Number(params[0]);
      const row = this.requests.find((r) => r.id === id);
      return (row as T) ?? null;
    }

    if (sql.includes('SELECT gold FROM hunter WHERE id = 1')) {
      return { gold: this.hunter.gold } as T;
    }

    throw new Error(`Unsupported getFirstAsync: ${sql}`);
  }

  async runAsync(source: string, ...params: unknown[]) {
    const sql = source.replace(/\s+/g, ' ').trim();

    if (sql.startsWith('INSERT INTO reward_request')) {
      const rewardId = Number(params[0]);
      const createdAt = String(params[1]);
      const goldCost = Number(params[2]);
      const rewardTitle = String(params[3]);
      const id = this.nextRequestId++;
      this.requests.push({
        id,
        reward_id: rewardId,
        status: 'requested',
        created_at: createdAt,
        gold_cost: goldCost,
        reward_title: rewardTitle,
        resolved_at: null,
      });
      return { changes: 1, lastInsertRowId: id };
    }

    if (sql.startsWith('INSERT INTO reward')) {
      const title = String(params[0]);
      const goldCost = Number(params[1]);
      const id = this.nextRewardId++;
      this.rewards.push({ id, title, gold_cost: goldCost, active: 1 });
      return { changes: 1, lastInsertRowId: id };
    }

    if (sql.startsWith('UPDATE reward SET title = ?, gold_cost = ?, active = ?')) {
      const title = String(params[0]);
      const goldCost = Number(params[1]);
      const active = Number(params[2]);
      const id = Number(params[3]);
      const row = this.rewards.find((r) => r.id === id);
      if (!row) return { changes: 0, lastInsertRowId: 0 };
      row.title = title;
      row.gold_cost = goldCost;
      row.active = active;
      return { changes: 1, lastInsertRowId: 0 };
    }

    if (sql.startsWith("UPDATE reward_request SET status = 'rejected'")) {
      const resolvedAt = String(params[0]);
      const id = Number(params[1]);
      const row = this.requests.find((r) => r.id === id && r.status === 'requested');
      if (!row) return { changes: 0, lastInsertRowId: 0 };
      row.status = 'rejected';
      row.resolved_at = resolvedAt;
      return { changes: 1, lastInsertRowId: 0 };
    }

    if (sql.startsWith("UPDATE reward_request SET status = 'approved'")) {
      const resolvedAt = String(params[0]);
      const id = Number(params[1]);
      const row = this.requests.find((r) => r.id === id && r.status === 'requested');
      if (!row) return { changes: 0, lastInsertRowId: 0 };
      row.status = 'approved';
      row.resolved_at = resolvedAt;
      return { changes: 1, lastInsertRowId: 0 };
    }

    if (sql.startsWith('UPDATE hunter SET gold = gold - ?')) {
      const cost = Number(params[0]);
      const minGold = Number(params[1]);
      if (this.hunter.gold < minGold) {
        return { changes: 0, lastInsertRowId: 0 };
      }
      this.hunter.gold -= cost;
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
      rewards: structuredClone(this.rewards),
      requests: structuredClone(this.requests),
      nextRewardId: this.nextRewardId,
      nextRequestId: this.nextRequestId,
    };

    try {
      await task(this);
    } catch (error) {
      this.hunter = snap.hunter;
      this.rewards = snap.rewards;
      this.requests = snap.requests;
      this.nextRewardId = snap.nextRewardId;
      this.nextRequestId = snap.nextRequestId;
      throw error;
    } finally {
      release();
    }
  }

  async withExclusiveTransactionAsync(
    task: (txn: MemoryDb) => Promise<void>
  ): Promise<void> {
    await this.runTransaction(task);
  }

  async withTransactionAsync(task: () => Promise<void>): Promise<void> {
    await this.runTransaction(async () => {
      await task();
    });
  }

  seedReward(partial: Partial<Reward> & Pick<Reward, 'title' | 'gold_cost'>): number {
    const id = this.nextRewardId++;
    this.rewards.push({
      id,
      title: partial.title,
      gold_cost: partial.gold_cost,
      active: partial.active ?? 1,
    });
    return id;
  }

  /** Bypass catalogue validation to plant malformed rows for negative tests. */
  plantBrokenReward(row: Reward): void {
    this.rewards.push(row);
    this.nextRewardId = Math.max(this.nextRewardId, row.id + 1);
  }
}

function dbOf(memory: MemoryDb) {
  return memory as unknown as Parameters<typeof requestReward>[0];
}

// --- Pure validators ---
assert(parseRewardGoldCost(40).ok === true, 'valid gold cost');
assert(parseRewardGoldCost(0).ok === false, 'zero gold rejected');
assert(parseRewardGoldCost(-5).ok === false, 'negative gold rejected');
assert(parseRewardGoldCost(1.5).ok === false, 'float gold rejected');
assert(parseRewardGoldCost(Number.NaN).ok === false, 'NaN gold rejected');
assert(parseRewardTitle('Extra gaming').ok === true, 'valid title');
assert(parseRewardTitle('   ').ok === false, 'blank title rejected');
assert(parseRewardTitle(12).ok === false, 'non-string title rejected');

async function run(): Promise<void> {
  // 1. Active reward request succeeds
  {
    const memory = new MemoryDb();
    const rewardId = memory.seedReward({ title: 'Anime night', gold_cost: 60 });
    const result = await requestReward(dbOf(memory), rewardId);
    assert(result.ok === true, '1 active request ok');
    if (result.ok) {
      assert(result.goldCost === 60, '1 snapshot cost');
      assert(result.rewardTitle === 'Anime night', '1 snapshot title');
    }
    assert(memory.hunter.gold === 100, '1 gold untouched on request');
    assert(memory.requests.length === 1 && memory.requests[0]?.status === 'requested', '1 pending');
  }

  // 2. Inactive reward request is rejected
  {
    const memory = new MemoryDb();
    const rewardId = memory.seedReward({ title: 'Off', gold_cost: 20, active: 0 });
    const result = await requestReward(dbOf(memory), rewardId);
    assert(result.ok === false && result.code === 'reward_inactive', '2 inactive rejected');
    assert(memory.requests.length === 0, '2 no request row');
  }

  // 3. Requesting does not deduct Gold (when affordable)
  {
    const memory = new MemoryDb();
    memory.hunter.gold = 50;
    const rewardId = memory.seedReward({ title: 'Game time', gold_cost: 40 });
    const result = await requestReward(dbOf(memory), rewardId);
    assert(result.ok === true, '3 affordable request ok');
    assert(memory.hunter.gold === 50, '3 gold unchanged on request');
  }

  // 3b. Insufficient Gold blocks the request itself
  {
    const memory = new MemoryDb();
    memory.hunter.gold = 15;
    const rewardId = memory.seedReward({ title: 'Too pricey', gold_cost: 40 });
    const result = await requestReward(dbOf(memory), rewardId);
    assert(
      result.ok === false && result.code === 'insufficient_gold',
      '3b cannot request unaffordable reward'
    );
    assert(memory.requests.length === 0, '3b no request row');
    assert(memory.hunter.gold === 15, '3b gold unchanged');
  }

  // 4 + 5. Insufficient Gold at approval (balance dropped after request) leaves pending
  {
    const memory = new MemoryDb();
    memory.hunter.gold = 50;
    const rewardId = memory.seedReward({ title: 'Costly', gold_cost: 40 });
    const req = await requestReward(dbOf(memory), rewardId);
    assert(req.ok === true, '4 request created');
    if (!req.ok) return;
    memory.hunter.gold = 10;
    const resolve = await resolveRewardRequest(dbOf(memory), req.requestId, 'approved');
    assert(
      resolve.ok === false && resolve.code === 'insufficient_gold',
      '4 insufficient gold error'
    );
    assert(memory.requests[0]?.status === 'requested', '5 still pending');
    assert(memory.hunter.gold === 10, '5 gold unchanged');
  }

  // 6. Successful approval deducts exact snapshotted cost
  {
    const memory = new MemoryDb();
    memory.hunter.gold = 100;
    const rewardId = memory.seedReward({ title: 'Snack', gold_cost: 25 });
    const req = await requestReward(dbOf(memory), rewardId);
    assert(req.ok === true, '6 request');
    if (!req.ok) return;
    const resolve = await resolveRewardRequest(dbOf(memory), req.requestId, 'approved');
    assert(resolve.ok === true && resolve.kind === 'approved', '6 approved');
    if (resolve.ok && resolve.kind === 'approved') {
      assert(resolve.goldCost === 25, '6 deducted snapshot');
      assert(resolve.goldBefore === 100 && resolve.goldAfter === 75, '6 gold math');
    }
    assert(memory.hunter.gold === 75, '6 hunter gold');
    assert(memory.requests[0]?.status === 'approved', '6 status approved');
    assert(memory.requests[0]?.resolved_at != null, '6 resolved_at set');
  }

  // 7. Double approval cannot deduct twice
  {
    const memory = new MemoryDb();
    memory.hunter.gold = 50;
    const rewardId = memory.seedReward({ title: 'Once', gold_cost: 20 });
    const req = await requestReward(dbOf(memory), rewardId);
    assert(req.ok === true, '7 request');
    if (!req.ok) return;
    const first = await resolveRewardRequest(dbOf(memory), req.requestId, 'approved');
    const second = await resolveRewardRequest(dbOf(memory), req.requestId, 'approved');
    assert(first.ok === true, '7 first ok');
    assert(second.ok === false && second.code === 'resolution_not_allowed', '7 second blocked');
    assert(memory.hunter.gold === 30, '7 deducted once');
  }

  // 8. Rejection does not deduct Gold
  {
    const memory = new MemoryDb();
    memory.hunter.gold = 80;
    const rewardId = memory.seedReward({ title: 'Nope', gold_cost: 50 });
    const req = await requestReward(dbOf(memory), rewardId);
    assert(req.ok === true, '8 request');
    if (!req.ok) return;
    const resolve = await resolveRewardRequest(dbOf(memory), req.requestId, 'rejected');
    assert(resolve.ok === true && resolve.kind === 'rejected', '8 rejected');
    assert(memory.hunter.gold === 80, '8 gold untouched');
    assert(memory.requests[0]?.status === 'rejected', '8 status');
  }

  // 9 + 10. Price/title changes after request do not change snapshot
  {
    const memory = new MemoryDb();
    const rewardId = memory.seedReward({ title: 'Original', gold_cost: 30 });
    const req = await requestReward(dbOf(memory), rewardId);
    assert(req.ok === true, '9 request');
    if (!req.ok) return;

    const updated = await updateReward(dbOf(memory), rewardId, {
      title: 'Changed',
      goldCost: 99,
      active: true,
    });
    assert(updated.ok === true, '9 catalogue updated');

    assert(memory.requests[0]?.reward_title === 'Original', '10 title snapshot fixed');
    assert(memory.requests[0]?.gold_cost === 30, '9 price snapshot fixed');

    memory.hunter.gold = 30;
    const resolve = await resolveRewardRequest(dbOf(memory), req.requestId, 'approved');
    assert(resolve.ok === true, '9 approve at snapshot price');
    assert(memory.hunter.gold === 0, '9 deducted 30 not 99');
  }

  // 11. Deactivation after request does not invalidate existing request
  {
    const memory = new MemoryDb();
    memory.hunter.gold = 50;
    const rewardId = memory.seedReward({ title: 'Later off', gold_cost: 20 });
    const req = await requestReward(dbOf(memory), rewardId);
    assert(req.ok === true, '11 request');
    if (!req.ok) return;

    await updateReward(dbOf(memory), rewardId, {
      title: 'Later off',
      goldCost: 20,
      active: false,
    });

    const resolve = await resolveRewardRequest(dbOf(memory), req.requestId, 'approved');
    assert(resolve.ok === true, '11 still approvable');
    assert(memory.hunter.gold === 30, '11 deducted');
  }

  // 12. Multiple pending requests cannot overspend Gold
  {
    const memory = new MemoryDb();
    memory.hunter.gold = 50;
    const a = memory.seedReward({ title: 'A', gold_cost: 40 });
    const b = memory.seedReward({ title: 'B', gold_cost: 40 });
    const reqA = await requestReward(dbOf(memory), a);
    const reqB = await requestReward(dbOf(memory), b);
    assert(reqA.ok && reqB.ok, '12 both requested');
    if (!reqA.ok || !reqB.ok) return;

    const first = await resolveRewardRequest(dbOf(memory), reqA.requestId, 'approved');
    const second = await resolveRewardRequest(dbOf(memory), reqB.requestId, 'approved');
    assert(first.ok === true, '12 first approved');
    assert(second.ok === false && second.code === 'insufficient_gold', '12 second blocked');
    assert(memory.hunter.gold === 10, '12 no overspend');
    assert(memory.requests[1]?.status === 'requested', '12 second still pending');
  }

  // 13. Concurrent approval attempts cannot deduct twice
  {
    const memory = new MemoryDb();
    memory.hunter.gold = 40;
    const rewardId = memory.seedReward({ title: 'Race', gold_cost: 40 });
    const req = await requestReward(dbOf(memory), rewardId);
    assert(req.ok === true, '13 request');
    if (!req.ok) return;

    const [a, b] = await Promise.all([
      resolveRewardRequest(dbOf(memory), req.requestId, 'approved'),
      resolveRewardRequest(dbOf(memory), req.requestId, 'approved'),
    ]);

    const successes = [a, b].filter((r) => r.ok);
    const failures = [a, b].filter((r) => !r.ok);
    assert(successes.length === 1, '13 exactly one success');
    assert(failures.length === 1, '13 exactly one failure');
    assert(memory.hunter.gold === 0, '13 deducted once');
    assert(memory.hunter.gold >= 0, '13 never negative');
  }

  // 14. Invalid Gold costs are rejected
  {
    const createBad = await createReward(dbOf(new MemoryDb()), {
      title: 'Bad',
      goldCost: 0,
    });
    assert(createBad.ok === false && createBad.code === 'invalid_reward_price', '14 create 0');

    const memory = new MemoryDb();
    memory.plantBrokenReward({ id: 9, title: 'Broken', gold_cost: -3, active: 1 });
    const req = await requestReward(dbOf(memory), 9);
    assert(req.ok === false && req.code === 'invalid_reward_price', '14 request malformed');
  }

  // 15. Gold can never become negative
  {
    const memory = new MemoryDb();
    memory.hunter.gold = 10;
    const rewardId = memory.seedReward({ title: 'Too much', gold_cost: 10 });
    const req = await requestReward(dbOf(memory), rewardId);
    assert(req.ok === true, '15 request at exact balance');
    if (!req.ok) return;
    memory.hunter.gold = 5;
    const resolve = await resolveRewardRequest(dbOf(memory), req.requestId, 'approved');
    assert(resolve.ok === false, '15 approval refused after balance drop');
    assert(memory.hunter.gold === 5, '15 gold unchanged');
    assert(memory.hunter.gold >= 0, '15 non-negative');
  }

  // Catalogue create success
  {
    const memory = new MemoryDb();
    const created = await createReward(dbOf(memory), { title: 'Park day', goldCost: 35 });
    assert(created.ok === true, 'create reward ok');
    assert(memory.rewards[0]?.title === 'Park day', 'create title stored');
  }

  // Web fallback: exclusive txn unsupported still allows approve/reject
  {
    const memory = new MemoryDb();
    memory.hunter.gold = 50;
    const rewardId = memory.seedReward({ title: 'Web path', gold_cost: 20 });
    const req = await requestReward(dbOf(memory), rewardId);
    assert(req.ok === true, 'web-fallback request');
    if (!req.ok) return;

    memory.withExclusiveTransactionAsync = async () => {
      throw new Error('withExclusiveTransactionAsync is not supported on web');
    };

    const resolve = await resolveRewardRequest(dbOf(memory), req.requestId, 'approved');
    assert(resolve.ok === true, 'web-fallback approve works via withTransactionAsync');
    assert(memory.hunter.gold === 30, 'web-fallback deducted');
  }

  console.log('PASS: reward engine request/approval/snapshot/concurrency checks');
}

void run().catch((error) => {
  console.error(error);
  process.exit(1);
});
