import test from 'node:test';
import assert from 'node:assert/strict';
import {LIST_OWNED_GAMES_SQL, LIST_OWNED_GAMES_WITH_DRAFT_SQL} from '../apps/web/server/owner-revision-queries.ts';

test('owner game list exposes revision device profile without exposing private source or artifact fields', () => {
  for (const query of [LIST_OWNED_GAMES_SQL, LIST_OWNED_GAMES_WITH_DRAFT_SQL]) {
    assert.match(query, /latest_device_profile/);
    assert.match(query, /device_profile/);
    assert.doesNotMatch(query, /storage_key|artifact_path|source_code|game_access/);
  }
});
