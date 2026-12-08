import type { SQLiteDatabase, SQLiteRunResult } from 'expo-sqlite';

import { withDbTransaction } from '@/db/with-db-transaction';
import type {
  CreateRewardResult,
  RequestRewardResult,
  ResolveRewardResult,
  RewardEngineError,
  UpdateRewardResult,
} from '@/game/types';
import type { RewardRequestStatus } from '@/types/hunter';

type RewardRow = {
  id: number;
  title: string;
  gold_cost: number;
  active: number;
};

type RewardRequestRow = {
  id: number;
  reward_id: number;
  status: RewardRequestStatus;
  gold_cost: number;
  reward_title: string;
  resolved_at: string | null;
};

class RewardEngineRollbackError extends Error {
  readonly engineError: RewardEngineError;

  constructor(engineError: RewardEngineError) {
    super(engineError.message);
    this.name = 'RewardEngineRollbackError';
    this.engineError = engineError;
  }
}

function err(code: RewardEngineError['code'], message: string): RewardEngineError {
  return { ok: false, code, message };
}

/**
 * Catalogue / snapshot Gold prices must be positive integers (>= 1).
 * Rejects floats, NaN, zero, and negatives instead of clamping.
 * Coerces numeric strings from some SQLite/web drivers.
 */
export function parseRewardGoldCost(value: unknown):
  | { ok: true; goldCost: number }
  | { ok: false; message: string } {
  const n =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim() !== ''
        ? Number(value)
        : Number.NaN;

  if (!Number.isInteger(n) || n < 1) {
    return { ok: false, message: 'reward Gold cost must be a positive integer' };
  }
  return { ok: true, goldCost: n };
}

export function parseRewardTitle(value: unknown):
  | { ok: true; title: string }
  | { ok: false; message: string } {
  if (typeof value !== 'string') {
    return { ok: false, message: 'reward title must be a string' };
  }
  const title = value.trim();
  if (!title) {
    return { ok: false, message: 'reward title must be non-empty' };
  }
  return { ok: true, title };
}

async function loadReward(
  db: SQLiteDatabase,
  rewardId: number
): Promise<RewardRow | null> {
  return db.getFirstAsync<RewardRow>(
    `SELECT id, title, gold_cost, active FROM reward WHERE id = ?`,
    rewardId
  );
}

async function loadRewardRequest(
  db: SQLiteDatabase,
  requestId: number
): Promise<RewardRequestRow | null> {
  return db.getFirstAsync<RewardRequestRow>(
    `SELECT id, reward_id, status, gold_cost, reward_title, resolved_at
     FROM reward_request
     WHERE id = ?`,
    requestId
  );
}

/**
 * Hunter requests an active reward they can currently afford.
 * Snapshots title + price. Does not deduct or reserve Gold (deduct happens on approval).
 */
export async function requestReward(
  db: SQLiteDatabase,
  rewardId: number
): Promise<RequestRewardResult> {
  if (!Number.isInteger(rewardId) || rewardId < 1) {
    return err('reward_not_found', 'Reward id is invalid');
  }

  const reward = await loadReward(db, rewardId);
  if (!reward) {
    return err('reward_not_found', `Reward ${rewardId} was not found`);
  }

  if (reward.active !== 1) {
    return err('reward_inactive', 'Inactive rewards cannot receive new requests');
  }

  const titleParsed = parseRewardTitle(reward.title);
  if (!titleParsed.ok) {
    return err('invalid_reward_title', titleParsed.message);
  }

  const costParsed = parseRewardGoldCost(reward.gold_cost);
  if (!costParsed.ok) {
    return err('invalid_reward_price', costParsed.message);
  }

  const hunter = await db.getFirstAsync<{ gold: number }>(
    'SELECT gold FROM hunter WHERE id = 1'
  );
  if (!hunter) {
    return err('hunter_not_found', 'Hunter row is missing');
  }

  const hunterGold =
    typeof hunter.gold === 'number' ? hunter.gold : Number(hunter.gold);
  if (!Number.isFinite(hunterGold) || hunterGold < costParsed.goldCost) {
    return err(
      'insufficient_gold',
      `Need ${costParsed.goldCost} Gold to request, hunter has ${hunterGold}`
    );
  }

  const createdAt = new Date().toISOString();
  const insert: SQLiteRunResult = await db.runAsync(
    `INSERT INTO reward_request
      (reward_id, status, created_at, gold_cost, reward_title, resolved_at)
     VALUES (?, 'requested', ?, ?, ?, NULL)`,
    rewardId,
    createdAt,
    costParsed.goldCost,
    titleParsed.title
  );

  return {
    ok: true,
    kind: 'requested',
    requestId: insert.lastInsertRowId,
    rewardId,
    rewardTitle: titleParsed.title,
    goldCost: costParsed.goldCost,
  };
}

/**
 * Parent resolves a pending reward request.
 * Approval deducts snapshotted Gold exactly once inside an exclusive transaction.
 * Insufficient Gold leaves the request pending and deducts nothing.
 */
export async function resolveRewardRequest(
  db: SQLiteDatabase,
  requestId: number,
  decision: 'approved' | 'rejected'
): Promise<ResolveRewardResult> {
  let outcome: ResolveRewardResult = err('request_not_found', 'Reward request not found');

  try {
    await withDbTransaction(db, async (txn) => {
      const request = await loadRewardRequest(txn, requestId);
      if (!request) {
        outcome = err('request_not_found', `Reward request ${requestId} was not found`);
        return;
      }

      if (request.status !== 'requested') {
        outcome = err(
          'resolution_not_allowed',
          `Request is ${request.status}, expected requested`
        );
        return;
      }

      const resolvedAt = new Date().toISOString();

      // Rejection never depends on Gold balance or a valid price snapshot.
      if (decision === 'rejected') {
        const claim: SQLiteRunResult = await txn.runAsync(
          `UPDATE reward_request
           SET status = 'rejected', resolved_at = ?
           WHERE id = ? AND status = 'requested'`,
          resolvedAt,
          requestId
        );

        if (claim.changes === 0) {
          outcome = err(
            'resolution_not_allowed',
            'Request was no longer pending when rejecting'
          );
          return;
        }

        outcome = { ok: true, kind: 'rejected', requestId };
        return;
      }

      const costParsed = parseRewardGoldCost(request.gold_cost);
      if (!costParsed.ok) {
        outcome = err('invalid_reward_price', costParsed.message);
        return;
      }

      const hunter = await txn.getFirstAsync<{ gold: number }>(
        'SELECT gold FROM hunter WHERE id = 1'
      );
      if (!hunter) {
        outcome = err('hunter_not_found', 'Hunter row is missing');
        return;
      }

      const hunterGold =
        typeof hunter.gold === 'number' ? hunter.gold : Number(hunter.gold);

      if (!Number.isFinite(hunterGold) || hunterGold < costParsed.goldCost) {
        outcome = err(
          'insufficient_gold',
          `Need ${costParsed.goldCost} Gold, hunter has ${hunterGold}`
        );
        return;
      }

      const claim: SQLiteRunResult = await txn.runAsync(
        `UPDATE reward_request
         SET status = 'approved', resolved_at = ?
         WHERE id = ? AND status = 'requested'`,
        resolvedAt,
        requestId
      );

      if (claim.changes === 0) {
        outcome = err(
          'resolution_not_allowed',
          'Request was no longer pending when approving'
        );
        return;
      }

      // Conditional deduct: never go negative; fails closed if balance raced away.
      const deduct: SQLiteRunResult = await txn.runAsync(
        `UPDATE hunter
         SET gold = gold - ?
         WHERE id = 1 AND gold >= ?`,
        costParsed.goldCost,
        costParsed.goldCost
      );

      if (deduct.changes === 0) {
        throw new RewardEngineRollbackError(
          err(
            'insufficient_gold',
            `Need ${costParsed.goldCost} Gold, hunter balance changed during approval`
          )
        );
      }

      const after = await txn.getFirstAsync<{ gold: number }>(
        'SELECT gold FROM hunter WHERE id = 1'
      );
      const goldAfter = after == null ? Number.NaN : Number(after.gold);
      if (!Number.isFinite(goldAfter) || goldAfter < 0) {
        throw new RewardEngineRollbackError(
          err('deduct_failed', 'Gold balance would become invalid')
        );
      }

      outcome = {
        ok: true,
        kind: 'approved',
        requestId,
        goldCost: costParsed.goldCost,
        goldBefore: hunterGold,
        goldAfter,
      };
    });
  } catch (error) {
    if (error instanceof RewardEngineRollbackError) {
      return error.engineError;
    }
    throw error;
  }

  return outcome;
}

/**
 * Create a catalogue reward. Description is not in the schema — title + cost only.
 */
export async function createReward(
  db: SQLiteDatabase,
  input: { title: string; goldCost: number }
): Promise<CreateRewardResult> {
  const titleParsed = parseRewardTitle(input.title);
  if (!titleParsed.ok) {
    return err('invalid_reward_title', titleParsed.message);
  }

  const costParsed = parseRewardGoldCost(input.goldCost);
  if (!costParsed.ok) {
    return err('invalid_reward_price', costParsed.message);
  }

  const insert: SQLiteRunResult = await db.runAsync(
    `INSERT INTO reward (title, gold_cost, active) VALUES (?, ?, 1)`,
    titleParsed.title,
    costParsed.goldCost
  );

  return {
    ok: true,
    kind: 'created',
    rewardId: insert.lastInsertRowId,
    title: titleParsed.title,
    goldCost: costParsed.goldCost,
  };
}

/**
 * Edit catalogue title / Gold cost / active flag.
 * Does not mutate existing reward_request snapshots.
 */
export async function updateReward(
  db: SQLiteDatabase,
  rewardId: number,
  input: { title: string; goldCost: number; active: boolean }
): Promise<UpdateRewardResult> {
  if (!Number.isInteger(rewardId) || rewardId < 1) {
    return err('reward_not_found', 'Reward id is invalid');
  }

  const existing = await loadReward(db, rewardId);
  if (!existing) {
    return err('reward_not_found', `Reward ${rewardId} was not found`);
  }

  const titleParsed = parseRewardTitle(input.title);
  if (!titleParsed.ok) {
    return err('invalid_reward_title', titleParsed.message);
  }

  const costParsed = parseRewardGoldCost(input.goldCost);
  if (!costParsed.ok) {
    return err('invalid_reward_price', costParsed.message);
  }

  const result: SQLiteRunResult = await db.runAsync(
    `UPDATE reward
     SET title = ?, gold_cost = ?, active = ?
     WHERE id = ?`,
    titleParsed.title,
    costParsed.goldCost,
    input.active ? 1 : 0,
    rewardId
  );

  if (result.changes === 0) {
    return err('reward_not_found', `Reward ${rewardId} was not found`);
  }

  return {
    ok: true,
    kind: 'updated',
    rewardId,
    title: titleParsed.title,
    goldCost: costParsed.goldCost,
    active: input.active,
  };
}

export async function setRewardActive(
  db: SQLiteDatabase,
  rewardId: number,
  active: boolean
): Promise<UpdateRewardResult> {
  const existing = await loadReward(db, rewardId);
  if (!existing) {
    return err('reward_not_found', `Reward ${rewardId} was not found`);
  }

  return updateReward(db, rewardId, {
    title: existing.title,
    goldCost: existing.gold_cost,
    active,
  });
}
