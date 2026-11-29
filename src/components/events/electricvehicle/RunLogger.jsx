import { useState } from 'react';
import { calculateRunScore, safeParseRuns } from './scoreUtils';
import {
  Button,
  Card,
  CheckboxField,
  Collapsible,
  EmptyState,
  NumberField,
  SectionHeading,
  StatusMessage,
  Stepper,
  TextAreaField,
  TextField,
  ToolHeader
} from '../../general/ui/primitives';
import { LEGACY_STORAGE_KEYS, storageKey } from '../../../seasons/storageKeys.js';
import { ACTIVE_SEASON } from '../../../seasons/manifest.js';
import { usePracticeSync } from '../../../data/usePracticeSync.js';

const STORAGE_KEY = storageKey('electricvehicle', 'practice-runs');
const WORKFLOW = [
  { label: 'Measure' },
  { label: 'Add rulings' },
  { label: 'Save & compare' }
];
const RULING_KEYS = [
  'failedRun',
  'bottleFullyPastLine',
  'bottlePastTarget',
  'movingBottleRequirementsMet',
  'competitionViolation',
  'constructionViolation',
  'nonModificationPenalty'
];
const RULING_SUMMARY = 'Rulings and notes (expand only if any apply)';

const emptyForm = () => ({
  label: '',
  targetTimeSec: '',
  runTimeSec: '',
  vehicleDistanceCm: '',
  bottleDistanceCm: '',
  pusherOpeningWidthCm: '',
  failedRun: false,
  bottlePastTarget: false,
  bottleFullyPastLine: false,
  movingBottleRequirementsMet: true,
  competitionViolation: false,
  constructionViolation: false,
  nonModificationPenalty: false,
  notes: ''
});
const numberOrNull = (value) => value === '' ? null : Number(value);

function getScore(form) {
  return calculateRunScore({
    targetTimeSec: numberOrNull(form.targetTimeSec),
    runTimeSec: numberOrNull(form.runTimeSec),
    vehicleDistanceCm: numberOrNull(form.vehicleDistanceCm),
    bottleDistanceCm: numberOrNull(form.bottleDistanceCm),
    pusherOpeningWidthCm: numberOrNull(form.pusherOpeningWidthCm),
    failedRun: form.failedRun,
    bottlePastTarget: form.bottlePastTarget,
    bottleFullyPastLine: form.bottleFullyPastLine,
    movingBottleRequirementsMet: form.movingBottleRequirementsMet,
    competitionViolation: form.competitionViolation,
    constructionViolation: form.constructionViolation,
    nonModificationPenalty: form.nonModificationPenalty
  });
}

export default function RunLogger({ currentUser }) {
  const [form, setForm] = useState(emptyForm);
  const [runs, setRuns] = useState([]);
  const {
    error,
    setError,
    status,
    loaded,
    busy,
    conflict,
    retry,
    canRetry,
    clearStatus,
    announce,
    persist,
    resolveConflict
  } = usePracticeSync({
    storageKey: STORAGE_KEY,
    legacyKey: LEGACY_STORAGE_KEYS.evPracticeRuns,
    eventId: 'electricvehicle',
    moduleId: 'practice-runs',
    season: ACTIVE_SEASON,
    currentUser,
    setEntries: setRuns,
    parsePayload: safeParseRuns,
    localSavedMessage: 'Run saved in this browser.'
  });
  const score = getScore(form);

  const update = (event) => {
    const { name, value, type, checked } = event.target;
    setForm((current) => ({ ...current, [name]: type === 'checkbox' ? checked : value }));
    setError('');
    clearStatus();
  };

  const saveRun = (event) => {
    event.preventDefault();
    if (!score) {
      clearStatus();
      setError(form.failedRun
        ? 'Enter a target time and the ES-measured pusher opening width.'
        : 'Enter target/run times, both ES-measured distances, and the pusher opening width.');
      return;
    }

    const entry = { ...form, score };
    if (persist([entry, ...runs])) {
      setForm(emptyForm());
      setError('');
    }
  };

  const removeRun = (index) => {
    if (persist(runs.filter((_, runIndex) => runIndex !== index))) {
      announce('Run removed from this browser.');
    }
  };

  const field = (label, name, unit, step = 'any') => (
    <NumberField label={label} unit={unit} step={step} name={name} value={form[name]} onChange={update} />
  );

  const check = (label, name) => (
    <CheckboxField key={name} label={label} name={name} checked={form[name]} onChange={update} />
  );

  const hasMeasurement = ['targetTimeSec', 'runTimeSec', 'vehicleDistanceCm', 'bottleDistanceCm', 'pusherOpeningWidthCm']
    .some((key) => form[key] !== '' || form.label !== '');
  const hasRulings = RULING_KEYS.some((key) => key === 'movingBottleRequirementsMet' ? !form[key] : form[key]) || Boolean(form.notes);
  const currentStep = score ? 2 : (hasMeasurement ? 1 : 0);
  const recentRuns = runs.slice(0, 2);
  const olderRuns = runs.slice(2);

  return (
    <div style={{ display: 'grid', gap: 16, maxWidth: 960 }}>
      <ToolHeader
        eyebrow={`Electric Vehicle C · ${ACTIVE_SEASON.year} · local-first with optional account backup`}
        title="Practice run journal"
        purpose="Log each practice run with the Event Supervisor's measurements and rulings, and keep a comparable history of scores as you tune the vehicle. Records stay in this browser by default; signing in can also back them up to your account."
        manualReference={`${ACTIVE_SEASON.year} Division C Rules Manual, EV sections 5–8 (pp. C28–C31)`}
        steps={[
          'Give the run a short session label (for example, "gearing adjustment").',
          'Enter the measured times and distances the Event Supervisor recorded.',
          'Tick any rulings that applied (failed run, violations, bottle line, moving-bottle requirements).',
          'Optionally add notes, then choose Save run. Every saved run appears below with its calculated score.'
        ]}
      >
        <p style={{ margin: 0, color: 'var(--color-text-secondary)', fontSize: 11, lineHeight: 1.5 }}>
          {`The displayed score follows the verified ${ACTIVE_SEASON.year} run formula; it cannot determine rule compliance.`}
        </p>
      </ToolHeader>

      <Card style={{ display: 'grid', gap: 0 }}>
        <Stepper steps={WORKFLOW} currentStep={currentStep} />
        <form onSubmit={saveRun} noValidate style={{ display: 'grid', gap: 14 }}>
          <SectionHeading as="h3" style={{ fontSize: 15 }}>Log a run</SectionHeading>
          <TextField label="Session label" name="label" value={form.label} onChange={update} placeholder="e.g. gearing adjustment" />
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
            {field('Target time', 'targetTimeSec', 's', '0.1')}
            {field('Actual run time', 'runTimeSec', 's', '0.01')}
            {field('Vehicle distance from target', 'vehicleDistanceCm', 'cm', '0.1')}
            {field('Bottle distance from line', 'bottleDistanceCm', 'cm', '0.1')}
            {field('Pusher opening width measured by ES', 'pusherOpeningWidthCm', 'cm', '0.1')}
          </div>
          <Collapsible summary={RULING_SUMMARY} defaultOpen={hasRulings} style={{ paddingTop: 0 }}>
            <div style={{ display: 'grid', gap: 7 }}>
              {check('Failed run', 'failedRun')}
              {check('Bottle fully beyond Bottle Line (earns −20)', 'bottleFullyPastLine')}
              {check('Bottle reached/passed Target Point', 'bottlePastTarget')}
              {check('Moving-bottle requirements met', 'movingBottleRequirementsMet')}
              {check('Competition violation recorded', 'competitionViolation')}
              {check('Construction violation recorded', 'constructionViolation')}
              {check('Non-modification penalty applies', 'nonModificationPenalty')}
            </div>
            <TextAreaField label="Notes" name="notes" rows={3} value={form.notes} onChange={update} />
          </Collapsible>
          {score && <StatusMessage>Calculated run score: <strong style={{ fontFamily: 'var(--font-mono)' }}>{score.totalScore.toFixed(2)}</strong></StatusMessage>}
          {error && <StatusMessage tone="error">{error}</StatusMessage>}
          {status.message && <StatusMessage tone={status.tone}>{status.message}</StatusMessage>}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center' }}>
            <Button type="submit" variant="primary" disabled={!loaded || busy} style={{ padding: '10px 14px' }}>Save run</Button>
            {canRetry && <Button onClick={retry} disabled={busy}>Retry account sync</Button>}
          </div>
        </form>
      </Card>

      {conflict && (
        <Card role="group" aria-label="Resolve account sync conflict" style={{ display: 'grid', gap: 10, borderColor: 'var(--color-border-danger)' }}>
          <SectionHeading as="h3" style={{ fontSize: 15 }}>Choose which run history to keep</SectionHeading>
          <p style={{ margin: 0, color: 'var(--color-text-secondary)', fontSize: 12, lineHeight: 1.5 }}>
            {conflict.reason === 'ownership-conflict'
              ? (conflict.canKeepLocal
                ? "This browser's saved runs are not linked to an account. Choose whether to back them up here or use the account copy."
                : "This browser's saved runs are linked to a different account. Sign in as that account to sync them, or keep the account copy here.")
              : 'This browser and your account have different copies. The chosen copy replaces both.'}
          </p>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {conflict.canKeepLocal !== false && (
              <Button onClick={() => resolveConflict('keep-local')} disabled={busy}>Keep this browser</Button>
            )}
            <Button onClick={() => resolveConflict('keep-account')} disabled={busy}>Keep account</Button>
          </div>
        </Card>
      )}

      <Card style={{ display: 'grid', gap: 12 }}>
        <SectionHeading as="h3" style={{ fontSize: 15 }}>Saved runs ({runs.length})</SectionHeading>
        {runs.length === 0
          ? <EmptyState>No runs saved in this browser yet.</EmptyState>
          : recentRuns.map((run, index) => (
            <article key={index} style={{ padding: 12, border: '1px solid var(--color-border-secondary)', borderRadius: 'var(--border-radius-md)', background: 'var(--color-background-primary)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center' }}>
                <strong>{run.label || (run.failedRun ? 'Failed run' : 'Practice run')}</strong>
                <strong style={{ fontFamily: 'var(--font-mono)' }}>{run.score.totalScore.toFixed(2)} pts</strong>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginTop: 8, color: 'var(--color-text-secondary)', fontSize: 11, fontFamily: 'var(--font-mono)' }}>
                <span>time {run.failedRun ? 'failed' : `${run.runTimeSec} s`}</span><span>vehicle {run.vehicleDistanceCm === '' ? '—' : `${run.vehicleDistanceCm} cm`}</span><span>bottle {run.bottleDistanceCm === '' ? '—' : `${run.bottleDistanceCm} cm`}</span>
              </div>
              {run.notes && <p style={{ margin: '8px 0 0', fontSize: 12, color: 'var(--color-text-secondary)' }}>{run.notes}</p>}
              <Button
                variant="danger"
                onClick={() => { if (window.confirm('Delete this locally saved run?')) removeRun(index); }}
                disabled={busy}
                style={{ marginTop: 8, padding: '4px 8px', fontSize: 11 }}
              >
                Delete
              </Button>
            </article>
          ))}
        {olderRuns.length > 0 && (
          <Collapsible summary={`Older runs (${olderRuns.length}) — expand to review`}>
            <div style={{ display: 'grid', gap: 10 }}>
              {olderRuns.map((run, offset) => {
                const index = offset + 2;
                return (
                  <article key={index} style={{ padding: 12, border: '1px solid var(--color-border-secondary)', borderRadius: 'var(--border-radius-md)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                      <strong>{run.label || 'Practice run'}</strong>
                      <strong style={{ fontFamily: 'var(--font-mono)' }}>{run.score.totalScore.toFixed(2)} pts</strong>
                    </div>
                    <Button
                      variant="danger"
                      onClick={() => { if (window.confirm('Delete this locally saved run?')) removeRun(index); }}
                      disabled={busy}
                      style={{ marginTop: 8, padding: '4px 8px', fontSize: 11 }}
                    >
                      Delete
                    </Button>
                  </article>
                );
              })}
            </div>
          </Collapsible>
        )}
      </Card>
    </div>
  );
}
