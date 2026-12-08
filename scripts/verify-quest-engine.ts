/**
 * Lightweight verification for quest progression helpers.
 * Run: bun scripts/verify-quest-engine.ts
 * No test framework required.
 */
import { xpRequiredForLevel } from '../src/constants/game';
import {
  applyXpGain,
  parseQuestPayout,
  parseStatRewards,
  statKeyToColumn,
} from '../src/game/progression-engine';

function assert(condition: boolean, message: string): void {
  if (!condition) {
    console.error(`FAIL: ${message}`);
    process.exit(1);
  }
}

assert(xpRequiredForLevel(1) === 150, 'L1 threshold');
assert(xpRequiredForLevel(2) === 200, 'L2 threshold');
assert(xpRequiredForLevel(3) === 250, 'L3 threshold');

const single = applyXpGain(1, 140, 20);
assert(
  single.level === 2 && single.xp === 10 && single.levelsGained === 1,
  `single level-up: ${JSON.stringify(single)}`
);

const multi = applyXpGain(1, 0, 150 + 200 + 50);
assert(
  multi.level === 3 && multi.xp === 50 && multi.levelsGained === 2,
  `multi level-up: ${JSON.stringify(multi)}`
);

const exact = applyXpGain(1, 0, 150);
assert(
  exact.level === 2 && exact.xp === 0 && exact.levelsGained === 1,
  `exact threshold: ${JSON.stringify(exact)}`
);

const noLevel = applyXpGain(1, 10, 20);
assert(
  noLevel.level === 1 && noLevel.xp === 30 && noLevel.levelsGained === 0,
  `no level-up: ${JSON.stringify(noLevel)}`
);

const negativeAward = applyXpGain(5, 40, -100);
assert(
  negativeAward.level === 5 &&
    negativeAward.xp === 40 &&
    negativeAward.levelsGained === 0,
  `negative award ignored: ${JSON.stringify(negativeAward)}`
);

const okStats = parseStatRewards(JSON.stringify({ str: 1, vit: 2, int: 1 }));
assert(okStats.ok === true, 'valid stats parse');
if (okStats.ok) {
  assert(okStats.rewards.str === 1, 'str reward');
  assert(okStats.rewards.vit === 2, 'vit reward');
  assert(okStats.rewards.int === 1, 'int reward');
}

assert(parseStatRewards('{').ok === false, 'invalid JSON rejected');
assert(parseStatRewards(JSON.stringify({ luck: 1 })).ok === false, 'unknown key rejected');
assert(parseStatRewards(JSON.stringify({ str: -1 })).ok === false, 'negative stat rejected');
assert(parseStatRewards(JSON.stringify({ str: 1.5 })).ok === false, 'float stat rejected');
assert(parseStatRewards('[]').ok === false, 'array rejected');

const okPayout = parseQuestPayout(20, 5);
assert(okPayout.ok === true, 'valid payout ok');
if (okPayout.ok) {
  assert(okPayout.xp === 20 && okPayout.gold === 5, 'valid payout values');
}
assert(parseQuestPayout(-1, 5).ok === false, 'negative XP rejected');
assert(parseQuestPayout(20, -1).ok === false, 'negative Gold rejected');
assert(parseQuestPayout(1.5, 5).ok === false, 'float XP rejected');
assert(parseQuestPayout(20, Number.NaN).ok === false, 'NaN Gold rejected');

assert(statKeyToColumn('int') === 'intel', 'int maps to intel');
assert(statKeyToColumn('str') === 'str', 'str maps to str');

console.log('PASS: quest engine progression and reward validation checks');
