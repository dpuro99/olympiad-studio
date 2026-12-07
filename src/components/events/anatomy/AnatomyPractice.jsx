import { useState } from 'react';
import { buildNotesCsv, safeParseNotes, STORAGE_KEY, SYSTEMS } from './anatomyNotes';
import { LEGACY_STORAGE_KEYS } from '../../../seasons/storageKeys.js';
import { ACTIVE_SEASON } from '../../../seasons/manifest.js';
import { usePracticeSync } from '../../../data/usePracticeSync.js';
import SyncConflictCard from '../../general/ui/SyncConflictCard.jsx';
import {
  Button,
  Card,
  Collapsible,
  SectionHeading,
  SelectField,
  StatusMessage,
  Stepper,
  TextAreaField,
  TextField,
  ToolHeader
} from '../../general/ui/primitives';

const WORKFLOW = [
  { label: 'Choose a system' },
  { label: 'Write the note' },
  { label: 'Save & export' }
];

export default function AnatomyPractice({ currentUser }) {
  const [systemId, setSystemId] = useState('respiratory');
  const [label, setLabel] = useState('');
  const [focus, setFocus] = useState('');
  const [notesText, setNotesText] = useState('');
  const [savedNotes, setSavedNotes] = useState([]);
  const [clearNotice, setClearNotice] = useState('');
  const {
    error: syncError,
    status,
    loaded,
    busy,
    conflict,
    clearStatus,
    announce,
    persist,
    clearLocal,
    resolveConflict
  } = usePracticeSync({
    storageKey: STORAGE_KEY,
    legacyKey: LEGACY_STORAGE_KEYS.anatomyNotebook,
    eventId: 'anatomy',
    moduleId: 'notebook',
    season: ACTIVE_SEASON,
    currentUser,
    setEntries: setSavedNotes,
    parsePayload: safeParseNotes,
    normalizePayload: (value) => Array.isArray(value) ? value : (value && value.notes ? value.notes : []),
    localSavedMessage: 'Note saved in this browser.',
    localClearedMessage: 'Notes cleared.',
    localLoadedMessage: 'Saved anatomy notes loaded from this browser.',
    localUnavailableMessage: 'Local storage unavailable; you can still export notes as CSV.',
    emptyPayload: []
  });

  const systemLabel = (id) => SYSTEMS.find((s) => s.id === id)?.label || id;
  const currentStep = notesText.trim() ? 2 : (label.trim() || focus.trim() ? 1 : 0);
  const recentNotes = savedNotes.slice(0, 2);
  const olderNotes = savedNotes.slice(2);

  const saveNotes = () => {
    const entry = { systemId, label, focus, notes: notesText };
    const updated = [entry, ...savedNotes];
    if (persist(updated)) {
      setLabel('');
      setFocus('');
      setNotesText('');
    }
  };

  const exportCsv = () => {
    const result = buildNotesCsv(savedNotes);
    const blob = new Blob([result], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `anatomy-c-${ACTIVE_SEASON.year}-notes.csv`;
    link.click();
    URL.revokeObjectURL(url);
    announce('Notes exported as CSV. The file contains only your entered notes.');
  };

  const clearNotes = () => {
    if (!window.confirm('Clear all saved anatomy notes in this browser?')) return;
    clearLocal();
    setClearNotice('Notes cleared.');
    setTimeout(() => setClearNotice(''), 3000);
  };

  const displayedMessage = [status.message, syncError, clearNotice].filter(Boolean).join(' ');
  const displayedIsError = status.tone === 'error' || Boolean(syncError);

  return (
    <div style={{ display: 'grid', gap: 16, maxWidth: 720 }}>
      <ToolHeader
        eyebrow={`Anatomy and Physiology C · ${ACTIVE_SEASON.year} · Manual C3–C5`}
        purpose={`A user-authored study journal for the ${ACTIVE_SEASON.year} respiratory, digestive, and immune systems. It does not contain preset quiz questions or simulated exam data — save only what you verify.`}
        manualReference={`${ACTIVE_SEASON.year} Division C Rules Manual, pp. C3–C5`}
        steps={[
          'Choose the system, then add a note label and a focus/topic.',
          `Record observations, questions, or verified facts from the ${ACTIVE_SEASON.year} manual.`,
          'Save in this browser profile. Signing in adds an optional account backup.'
        ]}
      />

      <SyncConflictCard
        conflict={conflict}
        busy={busy}
        onResolve={resolveConflict}
        title="Choose which anatomy notes to keep"
      />

      <Card style={{ display: 'grid', gap: 0 }}>
        <Stepper steps={WORKFLOW} currentStep={currentStep} />
        <form onSubmit={(e) => { e.preventDefault(); if (loaded) saveNotes(); }} style={{ display: 'grid', gap: 14 }}>
        <SectionHeading as="h3" style={{ fontSize: 15 }}>Add a note</SectionHeading>
        <SelectField label="System" value={systemId} onChange={(event) => { setSystemId(event.target.value); clearStatus(); }}>
          {SYSTEMS.map((system) => <option key={system.id} value={system.id}>{system.label}</option>)}
        </SelectField>
        <TextField label="Note label" value={label} onChange={(event) => { setLabel(event.target.value); clearStatus(); }} placeholder="e.g. respiratory disorders" />
        <TextField label="Focus / topic" value={focus} onChange={(event) => { setFocus(event.target.value); clearStatus(); }} placeholder="e.g. asthma mechanism" />
        <TextAreaField label="Notes" rows={4} value={notesText} onChange={(event) => { setNotesText(event.target.value); clearStatus(); }} placeholder={`Record observations, questions, or verified facts from the ${ACTIVE_SEASON.year} manual.`} />
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Button type="submit" variant="primary" disabled={!loaded || busy} style={{ padding: '9px 12px' }}>{busy ? 'Saving…' : loaded ? 'Save in this browser' : 'Loading saved notes…'}</Button>
          <Button type="button" onClick={exportCsv} style={{ padding: '9px 12px' }}>Export CSV</Button>
          <Button type="button" variant="danger" onClick={clearNotes} disabled={busy} style={{ padding: '9px 12px' }}>Clear notes</Button>
        </div>
        <StatusMessage tone={displayedIsError ? 'error' : 'status'}>{displayedMessage}</StatusMessage>
        </form>
      </Card>

      <Card style={{ display: 'grid', gap: 12 }}>
        <SectionHeading as="h3" style={{ fontSize: 15 }}>Saved notes ({savedNotes.length})</SectionHeading>
        {savedNotes.length === 0 ? <p style={{ margin: 0, color: 'var(--color-text-secondary)', fontSize: 12 }}>No notes saved in this browser yet.</p> : recentNotes.map((note, index) => (
          <article key={index} style={{ padding: 12, border: '1px solid var(--color-border-secondary)', borderRadius: 'var(--border-radius-md)', background: 'var(--color-background-primary)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center' }}>
              <div>
                <strong>{note.label || 'Note'}</strong>
                <div style={{ color: 'var(--color-text-secondary)', fontSize: 11, marginTop: 3 }}>{systemLabel(note.systemId)}</div>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 12, marginTop: 8, color: 'var(--color-text-secondary)', fontSize: 11, fontFamily: 'var(--font-mono)' }}>
              <span>Focus: {note.focus || '—'}</span>
            </div>
            {note.notes && <p style={{ margin: '8px 0 0', fontSize: 12, color: 'var(--color-text-secondary)' }}>{note.notes}</p>}
          </article>
        ))}
        {olderNotes.length > 0 && (
          <Collapsible summary={`Older notes (${olderNotes.length}) — expand to review`}>
            <div style={{ display: 'grid', gap: 10 }}>
              {olderNotes.map((note, offset) => (
                <article key={offset + 2} style={{ padding: 12, border: '1px solid var(--color-border-secondary)', borderRadius: 'var(--border-radius-md)' }}>
                  <strong>{note.label || 'Note'}</strong>
                  <div style={{ color: 'var(--color-text-secondary)', fontSize: 11, marginTop: 3 }}>{systemLabel(note.systemId)} · Focus: {note.focus || '—'}</div>
                  {note.notes && <p style={{ margin: '8px 0 0', fontSize: 12, color: 'var(--color-text-secondary)' }}>{note.notes}</p>}
                </article>
              ))}
            </div>
          </Collapsible>
        )}
      </Card>
    </div>
  );
}