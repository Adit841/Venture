/**
 * Focused checks for migration v5 quest_instance dedupe policy.
 * Run: bun scripts/verify-migration-v5.ts
 */
import {
  compareQuestInstanceMeaning,
  pickCanonicalQuestInstance,
  planQuestInstanceDedupe,
  questStatusRank,
  type QuestInstanceDedupeRow,
} from '../src/db/quest-instance-dedupe';

function assert(condition: boolean, message: string): void {
  if (!condition) {
    console.error(`FAIL: ${message}`);
    process.exit(1);
  }
}

function row(
  partial: Partial<QuestInstanceDedupeRow> & Pick<QuestInstanceDedupeRow, 'id' | 'status'>
): QuestInstanceDedupeRow {
  return {
    template_id: 1,
    date: '2026-05-10',
    proof_uri: null,
    completed_at: null,
    ...partial,
  };
}

assert(questStatusRank('approved') > questStatusRank('completed'), 'approved > completed');
assert(questStatusRank('completed') > questStatusRank('awaiting_approval'), 'completed > awaiting');
assert(
  questStatusRank('awaiting_approval') > questStatusRank('missed'),
  'awaiting > missed'
);
assert(questStatusRank('missed') > questStatusRank('pending'), 'missed > pending');

// Blind MIN(id) would keep pending id=1 and destroy completed history.
const pendingFirst = row({ id: 1, status: 'pending' });
const completedLater = row({
  id: 99,
  status: 'completed',
  completed_at: '2026-05-10T09:00:00.000Z',
});
assert(
  pickCanonicalQuestInstance([pendingFirst, completedLater]).id === 99,
  'completed wins over older pending'
);

const approved = row({
  id: 5,
  status: 'approved',
  proof_uri: 'proof://a',
  completed_at: '2026-05-10T10:00:00.000Z',
});
const completed = row({
  id: 1,
  status: 'completed',
  completed_at: '2026-05-10T08:00:00.000Z',
});
assert(pickCanonicalQuestInstance([completed, approved]).id === 5, 'approved beats completed');

const awaiting = row({
  id: 8,
  status: 'awaiting_approval',
  proof_uri: 'proof://pending-review',
});
const plainPending = row({ id: 2, status: 'pending' });
assert(
  pickCanonicalQuestInstance([plainPending, awaiting]).id === 8,
  'awaiting_approval + proof beats pending'
);

const missed = row({ id: 3, status: 'missed' });
assert(pickCanonicalQuestInstance([plainPending, missed]).id === 3, 'missed beats pending');

// Same status: prefer proof, then completed_at, then lower id.
const withProof = row({ id: 20, status: 'pending', proof_uri: 'note://retry' });
const withoutProof = row({ id: 10, status: 'pending' });
assert(
  pickCanonicalQuestInstance([withoutProof, withProof]).id === 20,
  'proof preferred at equal status'
);

const earlyDone = row({
  id: 30,
  status: 'completed',
  completed_at: '2026-05-10T07:00:00.000Z',
});
const lateDone = row({
  id: 31,
  status: 'completed',
  completed_at: '2026-05-10T11:00:00.000Z',
});
assert(
  pickCanonicalQuestInstance([lateDone, earlyDone]).id === 30,
  'earlier completion wins among completed twins'
);

assert(
  pickCanonicalQuestInstance([
    row({ id: 7, status: 'pending' }),
    row({ id: 4, status: 'pending' }),
  ]).id === 4,
  'lower id is deterministic tie-break'
);
assert(compareQuestInstanceMeaning(withoutProof, withoutProof) === 0, 'equal rows compare equal');

// Plan merges proof from sibling onto completed winner that lacked proof.
const winnerCompleted = row({
  id: 50,
  status: 'completed',
  completed_at: '2026-05-10T12:00:00.000Z',
});
const siblingWithProof = row({
  id: 51,
  status: 'pending',
  proof_uri: 'photo://preserved',
});
const plans = planQuestInstanceDedupe([winnerCompleted, siblingWithProof]);
assert(plans.length === 1, 'one duplicate group planned');
assert(plans[0].keepId === 50, 'completed kept');
assert(plans[0].deleteIds.includes(51), 'pending duplicate deleted');
assert(plans[0].merged.proofUri === 'photo://preserved', 'proof merged onto kept row');
assert(
  plans[0].merged.completedAt === '2026-05-10T12:00:00.000Z',
  'winner completed_at preserved'
);
assert(plans[0].merged.status === 'completed', 'winner status preserved');

// Fill completed_at from sibling when winner is awaiting_approval with proof only.
const awaitingOnly = row({
  id: 60,
  status: 'awaiting_approval',
  proof_uri: 'video://clip',
});
const staleCompleted = row({
  id: 61,
  status: 'pending',
  completed_at: '2026-05-10T06:00:00.000Z',
});
const fillPlan = planQuestInstanceDedupe([awaitingOnly, staleCompleted])[0];
assert(fillPlan.keepId === 60, 'awaiting kept over pending');
assert(fillPlan.merged.proofUri === 'video://clip', 'awaiting proof kept');
assert(
  fillPlan.merged.completedAt === '2026-05-10T06:00:00.000Z',
  'completed_at absorbed from sibling when winner lacked it'
);

// No plan for unique rows.
assert(planQuestInstanceDedupe([row({ id: 1, status: 'pending' })]).length === 0, 'no false plans');

// Distinct template/date groups stay independent.
const otherDay = row({
  id: 70,
  template_id: 1,
  date: '2026-05-11',
  status: 'pending',
});
const otherTemplate = row({
  id: 71,
  template_id: 2,
  date: '2026-05-10',
  status: 'pending',
});
assert(
  planQuestInstanceDedupe([pendingFirst, otherDay, otherTemplate]).length === 0,
  'different keys are not duplicates'
);

console.log('PASS: migration v5 canonical quest_instance dedupe policy');
