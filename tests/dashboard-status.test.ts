import test from 'node:test';
import assert from 'node:assert/strict';
import {
  deriveGameBuildOutcome,
  filterDashboardGames,
  formatIntegrationClientLabel,
  formatRelativeOrDate,
  summarizeDashboardMetrics,
  type DashboardGame,
} from '../apps/web/lib/dashboard-status.ts';

const VALIDATED_DRAFT: DashboardGame = {
  id: '11111111-1111-4111-8111-111111111111',
  title: 'Star Hopper',
  status: 'draft',
  visibility: 'private',
  latestRevision: null,
  sourceDraft: {savedAt: '2026-12-28T10:00:00.000Z', validated: true},
};

const UNVALIDATED_DRAFT: DashboardGame = {
  id: '22222222-2222-4222-8222-222222222222',
  title: 'Broken Prototype',
  status: 'draft',
  visibility: 'private',
  latestRevision: null,
  sourceDraft: {savedAt: '2026-12-28T10:05:00.000Z', validated: false},
};

const REJECTED_REVISION_GAME: DashboardGame = {
  id: '33333333-3333-4333-8333-333333333333',
  title: 'Dungeon Maze',
  status: 'draft',
  visibility: 'private',
  latestRevision: {
    id: '44444444-4444-4444-8444-444444444444',
    revisionNumber: 2,
    releaseVersion: '0.2.0',
    status: 'rejected',
    engineId: 'kaplay',
    engineVersion: '3001.0',
  },
  sourceDraft: null,
};

const PUBLISHED_GAME: DashboardGame = {
  id: '55555555-5555-4555-8555-555555555555',
  title: 'Pixel Drift',
  status: 'published',
  visibility: 'public',
  latestRevision: {
    id: '66666666-6666-4666-8666-666666666666',
    revisionNumber: 1,
    releaseVersion: '1.0.0',
    status: 'published',
    engineId: 'slopboy-native',
    engineVersion: '2.0',
  },
  sourceDraft: null,
};

test('#34 unvalidated drafts lock preview and surface validation failure state', () => {
  const outcome = deriveGameBuildOutcome(UNVALIDATED_DRAFT);
  assert.equal(outcome.tone, 'danger');
  assert.equal(outcome.needsAttention, true);
  assert.equal(outcome.canPreviewDraft, false);
  assert.ok(outcome.previewDisabledReason);
});

test('#34 validated private drafts unlock sandbox preview without fake live badges', () => {
  const outcome = deriveGameBuildOutcome(VALIDATED_DRAFT);
  assert.equal(outcome.tone, 'success');
  assert.equal(outcome.needsAttention, false);
  assert.equal(outcome.canPreviewDraft, true);
  assert.equal(outcome.previewDisabledReason, null);
});

test('#34 rejected or failed revisions surface explicit attention state', () => {
  const outcome = deriveGameBuildOutcome(REJECTED_REVISION_GAME);
  assert.equal(outcome.tone, 'danger');
  assert.equal(outcome.needsAttention, true);
  assert.match(outcome.label, /rejected/i);
});

test('#34 dashboard metrics stay honest when integration delegation is disabled or ready', () => {
  const games = [VALIDATED_DRAFT, UNVALIDATED_DRAFT, REJECTED_REVISION_GAME, PUBLISHED_GAME];

  const disabledSummary = summarizeDashboardMetrics(games, {
    state: 'disabled',
    pendingCount: 99,
    activeCount: 99,
  });
  assert.equal(disabledSummary.totalGames, 4);
  assert.equal(disabledSummary.readyOrLiveCount, 2);
  assert.equal(disabledSummary.attentionCount, 2);
  assert.equal(disabledSummary.pendingAppRequests, 0);
  assert.equal(disabledSummary.activeAppGrants, 0);

  const readySummary = summarizeDashboardMetrics(games, {
    state: 'ready',
    pendingCount: 1,
    activeCount: 2,
  });
  assert.equal(readySummary.pendingAppRequests, 1);
  assert.equal(readySummary.activeAppGrants, 2);
});

test('#34 filtering and search narrow My Games by attention, status, title, and engine', () => {
  const games = [VALIDATED_DRAFT, UNVALIDATED_DRAFT, REJECTED_REVISION_GAME, PUBLISHED_GAME];
  assert.equal(filterDashboardGames(games, 'all', '').length, 4);
  assert.equal(filterDashboardGames(games, 'attention', '').length, 2);
  assert.equal(filterDashboardGames(games, 'published', '').length, 1);
  assert.equal(filterDashboardGames(games, 'all', 'kaplay').length, 1);
  assert.equal(filterDashboardGames(games, 'all', 'star').length, 1);
});

test('#34 client labels and relative timestamps format predictably', () => {
  assert.equal(formatIntegrationClientLabel('chatgpt-prod', 'https://auth.openai.com'), 'ChatGPT');
  assert.equal(formatIntegrationClientLabel('claude-web', 'https://claude.ai'), 'Claude');
  assert.equal(formatIntegrationClientLabel('gemini-mcp', 'https://accounts.google.com'), 'Gemini');
  assert.equal(formatIntegrationClientLabel('custom-id', 'https://example.com'), 'External AI client');

  const base = Date.parse('2026-12-28T12:00:00.000Z');
  assert.equal(formatRelativeOrDate('2026-12-28T11:59:30.000Z', base), 'Just now');
  assert.equal(formatRelativeOrDate('2026-12-28T11:45:00.000Z', base), '15m ago');
  assert.equal(formatRelativeOrDate('2026-12-28T09:00:00.000Z', base), '3h ago');
});


test('dashboard search can find a revision by its target device profile', () => {
  const game: DashboardGame = {
    ...REJECTED_REVISION_GAME,
    latestRevision: {...REJECTED_REVISION_GAME.latestRevision!, deviceProfile: 'slopboy-wide'},
  };
  assert.deepEqual(filterDashboardGames([game], 'all', 'slopboy-wide'), [game]);
});
