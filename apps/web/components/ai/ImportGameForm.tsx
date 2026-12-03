'use client';

import {useState, type FormEvent} from 'react';
import {Alert, Button, Card, Chip, Input, Label, ListBox, Select, TextArea, TextField} from '@heroui/react';
import {PRIVATE_SOURCE_LIMIT, PRIVATE_SOURCE_TEMPLATE} from '@slopboy/cartridge/private-source-template';
import {isGameUuid} from '@slopboy/catalog';
import {V2ActionLink} from '../v2/V2RouteControls';
import {getTabSubmissionSeed, newGameSourceRequest, normalizePastedSource,
  rotateTabSubmissionSeed, scopedSubmissionId, sourceByteLength,
  type SourceIntent, type SourceLanguage} from '../../lib/ai/source-import';

type Diagnostic = {message: string; line?: number; column?: number};
const errors: Record<string, string> = {
  INVALID_METADATA: 'Add a title (up to 80 characters) and shorten the description if needed.',
  REJECTED_BY_VALIDATION: 'Your code needs changes before it can be saved.',
  SOURCE_QUOTA: 'Source storage or the hourly submission limit has been reached.',
  UNAUTHENTICATED: 'Sign in to Slopboy before saving your private game.',
  FORBIDDEN: 'Verify your Slopboy account email before saving.',
  INVALID_ORIGIN: 'This request was blocked by the site security checks. Reload and try again.',
  SUBMISSION_CONFLICT: 'The save request changed. Edit the source before trying again.',
  PRIVATE_STORAGE_UNAVAILABLE: 'Private storage is not available on this environment yet.',
};

export default function ImportGameForm() {
  const [saved, setSaved] = useState<{gameId: string; revisionId: string} | null>(null);
  const [needsSignIn, setNeedsSignIn] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [language, setLanguage] = useState<SourceLanguage>('typescript');
  const [source, setSource] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [diagnostics, setDiagnostics] = useState<Diagnostic[]>([]);
  const sourceBytes = sourceByteLength(source);
  const oversized = sourceBytes > PRIVATE_SOURCE_LIMIT;

  function clearFeedback() {
    setNotice('');
    setDiagnostics([]);
  }

  async function pasteFromClipboard() {
    if (busy) return;
    if (!navigator.clipboard?.readText) {
      setNotice('Clipboard access is unavailable. Use your browser Paste command in the source box.');
      return;
    }
    try {
      // Deliberately only inside this click handler; no auto-read on mount.
      const copied = await navigator.clipboard.readText();
      if (!copied) {
        setNotice('Clipboard is empty. Copy the game code from your AI chat first.');
        return;
      }
      const normalized = normalizePastedSource(copied);
      clearFeedback();
      setSource(normalized.source);
      if (normalized.language) setLanguage(normalized.language);
      setNotice(normalized.warning ?? 'Code pasted. Review it, then validate or save your private draft.');
    } catch {
      setNotice('Clipboard permission was denied. Click the source box and paste manually instead.');
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || oversized) return;
    const intent: SourceIntent = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'save'
      ? 'save' : 'validate';
    setBusy(true);
    setNotice('');
    setDiagnostics([]);
    try {
      const unchangedPayload = JSON.stringify(newGameSourceRequest(title, description, language, source, 'save'));
      const submission = intent === 'save'
        ? await scopedSubmissionId(getTabSubmissionSeed(), 'new-game', unchangedPayload) : undefined;
      const request = newGameSourceRequest(title, description, language, source, intent, submission);
      const response = await fetch('/api/manage/source', {method: 'POST',
        headers: {'Content-Type': 'application/json'}, body: JSON.stringify(request)});
      const result = await response.json() as {
        error?: string; diagnostics?: Diagnostic[]; gameId?: string; revisionId?: string;
      };
      if (response.status === 422) {
        setDiagnostics(Array.isArray(result.diagnostics) ? result.diagnostics : []);
        setNotice('Code validation failed. Fix these problems and try again.');
      } else if (!response.ok) {
        setNeedsSignIn(response.status === 401);
        setNotice(errors[result.error ?? ''] ?? 'Unable to complete the request right now. Try again.');
      } else if (intent === 'validate') {
        setNeedsSignIn(false);
        setNotice('Source checks passed. Save explicitly to keep it as a private draft.');
      } else if (result.gameId && isGameUuid(result.gameId) && result.revisionId && isGameUuid(result.revisionId)) {
        rotateTabSubmissionSeed();
        setSaved({gameId: result.gameId, revisionId: result.revisionId});
      } else {
        setNotice('Save returned an unexpected result. Check your dashboard before trying again.');
      }
    } catch {
      setNotice('Could not reach Slopboy. You can retry the same save without losing the source.');
    } finally {
      setBusy(false);
    }
  }

  if (saved) return <Card>
    <Card.Header className="p-6 pb-3 border-b border-separator flex flex-row flex-wrap items-center justify-between gap-2">
      <Card.Title className="text-2xl font-normal">Private draft saved</Card.Title>
      <Chip color="success" variant="soft">Stored</Chip>
    </Card.Header>
    <Card.Content className="p-6 space-y-2 text-sm">
      <p className="break-all font-mono text-xs text-muted">Game ID: <code>{saved.gameId}</code></p>
      <p className="break-all font-mono text-xs text-muted">Revision ID: <code>{saved.revisionId}</code></p>
    </Card.Content>
    <Card.Footer className="p-6 pt-0 flex flex-wrap gap-2.5">
      <V2ActionLink href={`/manage/${saved.gameId}/history`} variant="primary" size="sm">Open Version History ↗</V2ActionLink>
      <V2ActionLink href="/dashboard" variant="secondary" size="sm">Go to My Games</V2ActionLink>
    </Card.Footer>
  </Card>;

  return <Card>
    <Card.Header className="p-6 pb-4 border-b border-separator flex flex-row flex-wrap items-center justify-between gap-3">
      <div>
        <Card.Title className="text-2xl font-normal">Save a private source draft</Card.Title>
        <Card.Description>Source only · KAPLAY {PRIVATE_SOURCE_TEMPLATE.version} · Slopboy 1000</Card.Description>
      </div>
      <Chip variant="secondary">Private draft</Chip>
    </Card.Header>
    <Card.Content className="p-6">
      <form onSubmit={submit} className="flex min-w-0 flex-col gap-5">
        <Alert status="warning"><Alert.Indicator/><Alert.Content>
          <Alert.Title>Preview is not available yet</Alert.Title>
          <Alert.Description>Saving stores source text privately. It does not run, build, publish or share the game.</Alert.Description>
        </Alert.Content></Alert>
        <TextField isRequired isDisabled={busy}><Label>Game title</Label>
          <Input value={title} maxLength={80} placeholder="My little game"
            onChange={event => {setTitle(event.target.value); clearFeedback();}}/>
        </TextField>
        <TextField isDisabled={busy}><Label>Description (optional)</Label>
          <TextArea value={description} maxLength={2000} rows={3}
            onChange={event => {setDescription(event.target.value); clearFeedback();}}/>
        </TextField>
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <p className="text-sm text-muted">Paste one <code>.ts</code> or <code>.js</code> game module (up to 65,536 UTF-8 bytes).</p>
          <Button type="button" size="sm" variant="secondary" isDisabled={busy} onPress={pasteFromClipboard}>
            Paste from Clipboard
          </Button>
        </div>
        <Select fullWidth isDisabled={busy} value={language} onChange={value => {
          if (value === 'typescript' || value === 'javascript') {setLanguage(value); clearFeedback();}
        }}><Label>Language</Label><Select.Trigger><Select.Value/><Select.Indicator/></Select.Trigger>
          <Select.Popover><ListBox>
            <ListBox.Item id="typescript" textValue="TypeScript">TypeScript</ListBox.Item>
            <ListBox.Item id="javascript" textValue="JavaScript">JavaScript</ListBox.Item>
          </ListBox></Select.Popover>
        </Select>
        <TextField isRequired isDisabled={busy}><Label>Game code</Label>
          <TextArea className="font-mono text-sm" rows={16} spellCheck={false} autoCapitalize="none" autoCorrect="off"
            placeholder="import kaplay from 'kaplay'; …" value={source}
            onChange={event => {setSource(event.target.value); clearFeedback();}}/>
        </TextField>
        {oversized && <Alert status="danger"><Alert.Indicator/><Alert.Content>
          <Alert.Title>Source is too large to validate or save</Alert.Title>
          <Alert.Description>
            {sourceBytes.toLocaleString()} UTF-8 bytes pasted. The limit is {PRIVATE_SOURCE_LIMIT.toLocaleString()} bytes.
            Your text has not been truncated; shorten it before continuing.
          </Alert.Description>
        </Alert.Content></Alert>}
        {diagnostics.length > 0 && <Alert status="danger"><Alert.Indicator/><Alert.Content>
          <Alert.Title>Source checks found issues</Alert.Title>
          <ul className="mt-1 list-disc pl-4 text-xs space-y-1">{diagnostics.map((item, index) => <li key={index}>
            {item.line ? `Line ${item.line}${item.column ? `:${item.column}` : ''}: ` : ''}{item.message}
          </li>)}</ul>
        </Alert.Content></Alert>}
        {needsSignIn && <Alert status="default"><Alert.Indicator/><Alert.Content>
          <Alert.Description>
            <a className="underline font-semibold" href="/auth/sign-in" target="_blank" rel="noopener noreferrer">Sign in in a new tab</a>
            {' '}then return here to keep working with your pasted source.
          </Alert.Description>
        </Alert.Content></Alert>}
        {notice && <Alert status="default"><Alert.Indicator/><Alert.Content>
          <Alert.Description><span role="status">{notice}</span></Alert.Description>
        </Alert.Content></Alert>}
        <div className="flex flex-wrap gap-2.5 pt-1">
          <Button type="submit" value="validate" variant="secondary" isDisabled={busy || oversized || !source.trim()}>
            Check source
          </Button>
          <Button type="submit" value="save" variant="primary" isDisabled={busy || oversized || !source.trim()}>
            Save private draft
          </Button>
        </div>
        <p className="text-xs text-muted border-t border-separator pt-3">
          Your game code stays in this form until you click Check or Save. Saving requires a signed-in, verified Slopboy account.
        </p>
      </form>
    </Card.Content>
  </Card>;
}
