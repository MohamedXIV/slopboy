'use client';

import {useEffect, useState, type FormEvent} from 'react';
import {useRouter} from 'next/navigation';
import {
  Alert,
  Button,
  Card,
  Chip,
  Input,
  Label,
  ListBox,
  Select,
  Spinner,
  TextArea,
  TextField,
} from '@heroui/react';
import V2CartridgeArt from '../v2/V2CartridgeArt';
import {CartridgeIcon, makeCartridgeEmblem} from './DashboardIcons';
import './dashboard-studio.css';
import PrivateSourceForm from './PrivateSourceForm';
import GameSharingAndStatsPanel from './GameSharingAndStatsPanel';

type Metadata = {title: string; tagline: string; description: string; genre: string};
const initial: Metadata = {title: '', tagline: '', description: '', genre: 'Other'};
const GENRES = ['Arcade', 'Shooter', 'Puzzle', 'Action', 'Adventure', 'Strategy', 'Other'] as const;

export default function GameManagementForm({
  gameId,
  platform = false,
  existing,
}: {
  gameId?: string;
  platform?: boolean;
  existing?: Metadata;
}) {
  const router = useRouter();
  const [fields, setFields] = useState<Metadata>(existing ?? initial);
  const [loading, setLoading] = useState(Boolean(gameId && !existing));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [revisions, setRevisions] = useState<{id: string; number: number; status: string}[]>([]);

  useEffect(() => {
    if (!gameId) return;
    const controller = new AbortController();
    fetch('/api/manage/games/' + encodeURIComponent(gameId), {
      cache: 'no-store',
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw Error('Game unavailable');
        return response.json();
      })
      .then(({game}) => {
        setRevisions(Array.isArray(game.revisions) ? game.revisions : []);
        setFields({
          title: game.title,
          tagline: game.tagline ?? '',
          description: game.description ?? '',
          genre: game.genre,
        });
        setLoading(false);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setError('Game unavailable');
          setLoading(false);
        }
      });
    return () => controller.abort();
  }, [gameId, existing]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const response = await fetch(
        gameId ? '/api/manage/games/' + encodeURIComponent(gameId) : '/api/manage/games',
        {
          method: gameId ? 'PATCH' : 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify(gameId ? fields : {metadata: fields, platform}),
        },
      );
      if (!response.ok) {
        throw Error('Unable to save the game. Check your permissions and try again.');
      }
      const data = await response.json();
      if (platform) window.location.reload();
      else {
        router.push('/games/' + data.game.id);
        router.refresh();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to save game');
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <Card>
        <Card.Content className="p-6 flex flex-row items-center gap-3">
          <Spinner size="sm" />
          <p className="text-sm text-muted">Loading cartridge workbench…</p>
        </Card.Content>
      </Card>
    );
  }

  if (error === 'Game unavailable') {
    return (
      <Alert status="danger">
        <Alert.Indicator />
        <Alert.Content>
          <Alert.Description>
            <span role="alert">{error}</span>
          </Alert.Description>
        </Alert.Content>
      </Alert>
    );
  }

  const previewTitle = fields.title.trim() || 'Untitled Cartridge';
  const previewId = gameId ?? 'new-draft-preview';

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <Card.Header className="p-6 pb-4 border-b border-separator flex flex-row flex-wrap items-start justify-between gap-2">
          <div>
            <p className="inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-accent">
              <CartridgeIcon /> Cartridge Label &amp; Revisions
            </p>
            <Card.Title className="mt-1 text-xl font-medium">
              {gameId ? 'Game details & live cartridge preview' : 'Create private game'}
            </Card.Title>
            <Card.Description>
              Private drafts stay hidden from public discovery; validated drafts can be tested in isolated preview or shared with invited friends.
            </Card.Description>
          </div>
          {gameId && <Chip variant="secondary">{revisions.length} revisions</Chip>}
        </Card.Header>

        <Card.Content className="p-6 flex flex-col gap-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Live Procedural Cartridge Preview */}
            <aside className="lg:col-span-4 rounded-[var(--radius)] border border-border overflow-hidden">
              <div className="sb-cartridge-stage sb-studio-dotgrid p-5">
                <V2CartridgeArt
                  id={previewId}
                  title={previewTitle}
                  emblem={makeCartridgeEmblem(previewTitle)}
                  index={0}
                />
              </div>
              <div className="p-3.5 bg-[var(--surface-secondary)] flex flex-col gap-1 text-center">
                <span className="font-mono text-[11px] uppercase tracking-[0.1em] text-muted">
                  Live Shell Preview · {fields.genre}
                </span>
                <p className="text-xs text-muted line-clamp-2">
                  {fields.tagline.trim() || 'Add a short tagline to describe your cartridge.'}
                </p>
              </div>
            </aside>

            {/* Metadata Form */}
            <form onSubmit={submit} className="lg:col-span-8 flex flex-col gap-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="sm:col-span-2">
                  <TextField isRequired>
                    <Label>Title ({fields.title.length}/80)</Label>
                    <Input
                      value={fields.title}
                      maxLength={80}
                      placeholder="e.g. Star Hopper"
                      onChange={(e) => setFields({...fields, title: e.target.value})}
                    />
                  </TextField>
                </div>

                <Select
                  fullWidth
                  value={fields.genre}
                  onChange={(value) => {
                    if (value) setFields({...fields, genre: String(value)});
                  }}
                >
                  <Label>Genre</Label>
                  <Select.Trigger>
                    <Select.Value />
                    <Select.Indicator />
                  </Select.Trigger>
                  <Select.Popover>
                    <ListBox>
                      {GENRES.map((genre) => (
                        <ListBox.Item key={genre} id={genre} textValue={genre}>
                          {genre}
                        </ListBox.Item>
                      ))}
                    </ListBox>
                  </Select.Popover>
                </Select>
              </div>

              <TextField>
                <Label>Tagline ({fields.tagline.length}/160)</Label>
                <Input
                  value={fields.tagline}
                  maxLength={160}
                  placeholder="One-line hook shown in libraries and shared cards"
                  onChange={(e) => setFields({...fields, tagline: e.target.value})}
                />
              </TextField>

              <TextField>
                <Label>Description ({fields.description.length}/2000)</Label>
                <TextArea
                  rows={3}
                  value={fields.description}
                  maxLength={2000}
                  placeholder="Controls, premise, and what players should expect…"
                  onChange={(e) => setFields({...fields, description: e.target.value})}
                />
              </TextField>

              {error && (
                <Alert status="danger">
                  <Alert.Indicator />
                  <Alert.Content>
                    <Alert.Description>
                      <span role="alert">{error}</span>
                    </Alert.Description>
                  </Alert.Content>
                </Alert>
              )}

              <div className="flex items-center justify-end pt-1">
                <Button type="submit" variant="primary" isPending={busy} isDisabled={busy}>
                  {gameId ? 'Save metadata' : 'Create game'}
                </Button>
              </div>
            </form>
          </div>

          {gameId && (
            <section className="border-t border-separator pt-5 flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-medium">Immutable Revisions</h2>
                <span className="font-mono text-xs text-muted">{revisions.length} total</span>
              </div>
              {revisions.length === 0 ? (
                <p className="text-sm text-muted">
                  No immutable cartridge revisions built yet. Save validated source code below to prepare a revision.
                </p>
              ) : (
                <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {revisions.map((revision) => (
                    <li
                      key={revision.id}
                      className="rounded-[var(--field-radius)] border border-border bg-[var(--surface-secondary)] px-3.5 py-2.5 flex items-center justify-between gap-2 text-sm"
                    >
                      <div className="flex items-center gap-2">
                        <span className="font-semibold">Rev {revision.number}</span>
                        <Chip
                          variant="soft"
                          color={
                            revision.status === 'published'
                              ? 'success'
                              : revision.status === 'rejected'
                                ? 'danger'
                                : 'default'
                          }
                        >
                          {revision.status}
                        </Chip>
                      </div>
                      <code className="font-mono text-[11px] text-muted" title={revision.id}>
                        {revision.id.slice(0, 8)}
                      </code>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </Card.Content>
      </Card>

      {gameId && <PrivateSourceForm gameId={gameId} />}
      {gameId && !platform && <GameSharingAndStatsPanel gameId={gameId} />}
    </div>
  );
}
