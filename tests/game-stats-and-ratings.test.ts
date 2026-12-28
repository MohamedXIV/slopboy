import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {
  computeAverageSessionMs,
  formatRatingLabel,
  starDescriptor,
  summarizeMilestones,
  validateSpoilerSafeMilestones,
} from '../apps/web/lib/game-stats-contract.ts';

test('#37 session average and rating labels stay honest without fabricated metrics', () => {
  assert.equal(computeAverageSessionMs(0, 0), 0);
  assert.equal(computeAverageSessionMs(4, 1_200_000), 300_000);
  assert.equal(formatRatingLabel(0, 0), 'No ratings yet');
  assert.equal(formatRatingLabel(4.25, 8), '4.3 / 5');
  assert.match(starDescriptor(5), /5 stars/);
  assert.match(starDescriptor(null), /Select/);
});

test('#37 spoiler-safe milestone contract rejects untrusted coin/reward/xp minting fields', () => {
  const valid = validateSpoilerSafeMilestones([
    {id: 'ch1', label: 'Reached the Sunken Gate', unlocked: true, spoilerSafe: true},
    {id: 'ch2', label: 'Cleared the Sky Bridge', unlocked: false, spoilerSafe: true},
  ]);
  assert.ok(valid);
  assert.equal(valid.length, 2);

  // Never fabricate a main-story percentage for arcade/endless genres
  assert.deepEqual(summarizeMilestones(valid, 'Arcade'), {
    hasAuthoredMilestones: true,
    unlockedCount: 1,
    totalCount: 2,
    progressPercent: null,
  });

  // Authored adventure milestones can show completion ratio
  assert.deepEqual(summarizeMilestones(valid, 'Adventure'), {
    hasAuthoredMilestones: true,
    unlockedCount: 1,
    totalCount: 2,
    progressPercent: 50,
  });

  // Untrusted game JS payloads attempting to mint coins, currency, xp, or trusted achievements are rejected
  for (const malicious of [
    [{id: 'm1', label: 'Win', unlocked: true, spoilerSafe: true, coins: 9999}],
    [{id: 'm1', label: 'Win', unlocked: true, spoilerSafe: true, reward: 'gold'}],
    [{id: 'm1', label: 'Win', unlocked: true, spoilerSafe: true, xp: 500}],
    [{id: 'm1', label: 'Win', unlocked: true, spoilerSafe: true, trusted: true}],
    [{id: 'm1', label: 'Spoiler', unlocked: true, spoilerSafe: false}],
  ]) {
    assert.equal(validateSpoilerSafeMilestones(malicious), null, JSON.stringify(malicious));
  }
});

test('#37 ratings, play-event, and creator stats routes enforce origin checks, bounded payloads, and no-store headers', () => {
  const ratingsRoute = readFileSync(
    resolve(process.cwd(), 'apps/web/app/api/games/[gameId]/ratings/route.ts'),
    'utf8',
  );
  assert.match(ratingsRoute, /sameOriginMutation\(/);
  assert.match(ratingsRoute, /parseRatingInput\(/);
  assert.match(ratingsRoute, /'Cache-Control':\s*'private, no-store'/);

  const playEventRoute = readFileSync(
    resolve(process.cwd(), 'apps/web/app/api/games/[gameId]/play-event/route.ts'),
    'utf8',
  );
  assert.match(playEventRoute, /sameOriginMutation\(/);
  assert.match(playEventRoute, /parsePlayEventInput\(/);
  assert.match(playEventRoute, /'Cache-Control':\s*'private, no-store'/);

  const statsRoute = readFileSync(
    resolve(process.cwd(), 'apps/web/app/api/manage/games/[gameId]/stats/route.ts'),
    'utf8',
  );
  assert.match(statsRoute, /currentSubject\(/);
  assert.match(statsRoute, /emailVerified/);
  assert.match(statsRoute, /'Cache-Control':\s*'private, no-store'/);
});
