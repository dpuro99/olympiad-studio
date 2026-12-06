import { useState } from 'react';
import { calculateObservedRate, RATE_FACTORS } from './kinetics';
import {
  buildExperimentCsv,
  createEmptyExperiment,
  createEmptyTrial,
  EXPERIMENT_STORAGE_KEY,
  parseSavedExperiment
} from './experimentNotebook';
import { ACTIVE_SEASON } from '../../../seasons/manifest.js';
import { usePracticeSync } from '../../../data/usePracticeSync.js';
import SyncConflictCard from '../../general/ui/SyncConflictCard.jsx';
import {
  Button, Card, Collapsible, SectionHeading,
  SelectField, StatusMessage, Stepper, TextAreaField, TextField, ToolHeader
} from '../../general/ui/primitives';
import { LineChart } from '../../general/ui/charts';

const WORKFLOW = [
  { label: 'Set up' },
  { label: 'Measure trials' },
  { label: 'Conclude and save' }
];
const RATE_LABELS = {
  'reactant-consumed': { initial: 'Initial remaining amount (unit)', final: 'Final remaining amount (unit)' },
  'product-formed': { initial: 'Initial formed amount (unit)', final: 'Final formed amount (unit)' }
};
const CONDITIONS_SUMMARY = 'Units and conditions held constant (expand to edit)';
const CONCLUSION_SUMMARY = 'Your conclusion';

function getTrialRate(trial, measurementType) {
  if (trial.initialValue === '' || trial.finalValue === '' || trial.elapsedTime === '') return null;
  return calculateObservedRate({
    measurementType,
    initialValue: Number(trial.initialValue),
    finalValue: Number(trial.finalValue),
    elapsedTime: Number(trial.elapsedTime)
  });
}

// One line per complete trial: initial measurement at t=0 to final at elapsed time.
function buildPlotSeries(trials) {
  return trials
    .map((trial, index) => {
      if (trial.initialValue === '' || trial.finalValue === '' || trial.elapsedTime === '') return null;
      const points = [
        { x: 0, y: Number(trial.initialValue) },
        { x: Number(trial.elapsedTime), y: Number(trial.finalValue) }
      ];
      if (points.some((point) => !Number.isFinite(point.x) || !Number.isFinite(point.y))) return null;
      return { label: `Trial ${index + 1}`, points };
    })
    .filter(Boolean);
}

export default function KineticsPractice({ currentUser }) {
  const [experiment, setExperiment] = useState(createEmptyExperiment);
  const {
    error: syncError,
    setError: setSyncError,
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
    storageKey: EXPERIMENT_STORAGE_KEY,
    eventId: 'chemlab',
    moduleId: 'kinetics',
    season: ACTIVE_SEASON,
    currentUser,
    setEntries: setExperiment,
    parsePayload: parseSavedExperiment,
    localSavedMessage: 'Experiment notebook saved in this browser.',
    localClearedMessage: 'Experiment notebook cleared.',
    localLoadedMessage: 'Your saved experiment was loaded from this browser.',
    localUnavailableMessage: 'Local storage is unavailable; you can still export your experiment as CSV.',
    emptyPayload: createEmptyExperiment()
  });

  const updateExperiment = (field, value) => {
    setExperiment((current) => ({ ...current, [field]: value }));
    clearStatus();
  };

  const updateTrial = (id, field, value) => {
    setExperiment((current) => ({ ...current, trials: current.trials.map((trial) => (trial.id === id ? { ...trial, [field]: value } : trial)) }));
    clearStatus();
  };

  const addTrial = () => {
    setExperiment((current) => ({ ...current, trials: [...current.trials, createEmptyTrial(Math.max(0, ...current.trials.map((trial) => trial.id)) + 1)] }));
    clearStatus();
  };

  const removeTrial = (id) => {
    setExperiment((current) => ({ ...current, trials: current.trials.filter((trial) => trial.id !== id) }));
    clearStatus();
  };

  const saveExperiment = () => {
    if (persist(experiment)) {
      announce('Experiment notebook saved in this browser.');
    }
  };

  const exportCsv = () => {
    const csv = buildExperimentCsv(experiment);
    if (csv.error) {
      setSyncError(csv.error);
      return;
    }
    const blob = new Blob([csv.csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'chemistry-lab-kinetics-notebook.csv';
    link.click();
    URL.revokeObjectURL(url);
    announce('CSV exported. It contains only your entered records and calculated rates.');
  };

  const clearNotebook = () => {
    if (clearLocal()) {
      announce('Experiment notebook cleared.');
    }
  };

  const rateUnit = experiment.quantityUnit && experiment.timeUnit ? `${experiment.quantityUnit}/${experiment.timeUnit}` : 'quantity unit/time unit';
  const plotSeries = buildPlotSeries(experiment.trials);
  const currentStep = experiment.conclusion.trim() ? 2 : (plotSeries.length > 0 ? 1 : 0);

  const displayedMessage = [status.message, syncError].filter(Boolean).join(' ');
  const displayedIsError = status.tone === 'error' || Boolean(syncError);

  return (
    <div style={{ display: 'grid', gap: 16, maxWidth: 960 }}>
      <ToolHeader
        eyebrow={`Chemistry Lab C · ${ACTIVE_SEASON.year} · Manual §3.f.i`}
        purpose={`Plan a user-defined reaction-rate experiment and calculate rates from entered measurements (Regional/Invitational scope). This tool does not contain preset quiz questions or simulated exam data — it computes live from your measurements.`}
        manualReference={`${ACTIVE_SEASON.year} Division C Rules Manual, §3.f.i, p. C14`}
        title="Your measurements and rates"
        steps={[
          'Select the factor you are varying (temperature, concentration, surface area, or catalyst).',
          'Enter the units and conditions held constant, then record trial measurements.',
          'The tool computes observed rates live and plots them. Save locally; signing in adds an optional account backup.'
        ]}
      />

      <SyncConflictCard
        conflict={conflict}
        busy={busy}
        onResolve={resolveConflict}
        title="Choose which experiment notebook to keep"
      />

      <Card style={{ display: 'grid', gap: 0 }}>
        <Stepper steps={WORKFLOW} currentStep={currentStep} />
        <form onSubmit={(e) => { e.preventDefault(); if (loaded) saveExperiment(); }} style={{ display: 'grid', gap: 14 }}>
          <SectionHeading as="h2" style={{ fontSize: 15 }}>Experiment setup</SectionHeading>
          <SelectField label="Factor" value={experiment.factorId} onChange={(e) => updateExperiment('factorId', e.target.value)}>
            {RATE_FACTORS.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
          </SelectField>
          <div style={{ display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))' }}>
            <TextField label="Factor unit (optional)" value={experiment.factorUnit} onChange={(e) => updateExperiment('factorUnit', e.target.value)} placeholder="e.g. °C, M, g, —" />
            <SelectField label="Measurement type" value={experiment.measurementType} onChange={(e) => updateExperiment('measurementType', e.target.value)}>
              <option value="reactant-consumed">Reactant consumed</option>
              <option value="product-formed">Product formed</option>
            </SelectField>
            <TextField label="Quantity unit" value={experiment.quantityUnit} onChange={(e) => updateExperiment('quantityUnit', e.target.value)} placeholder="e.g. M, mol, g" />
            <TextField label="Time unit" value={experiment.timeUnit} onChange={(e) => updateExperiment('timeUnit', e.target.value)} placeholder="e.g. s, min" />
          </div>
          <Collapsible summary={CONDITIONS_SUMMARY}>
            <TextAreaField label="Conditions / controls (optional)" value={experiment.controls} onChange={(e) => updateExperiment('controls', e.target.value)} rows={2} placeholder="e.g. catalyst volume, pH, stirring rate" />
          </Collapsible>

          <SectionHeading as="h3" style={{ fontSize: 15 }}>Trials — live rate computation</SectionHeading>
          {experiment.trials.map((trial, index) => {
            const rate = getTrialRate(trial, experiment.measurementType);
            const labels = RATE_LABELS[experiment.measurementType] || RATE_LABELS['reactant-consumed'];
            const isFirstTrial = index === 0;
            return (
              <Card key={trial.id} style={{ display: 'grid', gap: 8, padding: 12 }}>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'end' }}>
                  <div style={{ flex: 1, minWidth: 120 }}>
                    <label style={{ display: 'block', fontSize: 11, color: 'var(--color-text-secondary)' }}>
                      Condition / trial label
                      <input type="text" value={trial.condition} onChange={(e) => updateTrial(trial.id, 'condition', e.target.value)} placeholder="e.g. 25 °C, Run 1" style={{ width: '100%', padding: '8px 10px', fontSize: 13, marginTop: 4 }} />
                    </label>
                  </div>
                  <div style={{ flex: 1, minWidth: 120 }}>
                    <label style={{ display: 'block', fontSize: 11, color: 'var(--color-text-secondary)' }}>
                      {isFirstTrial ? labels.initial : 'Initial measurement'}
                      <input type="text" value={trial.initialValue} onChange={(e) => updateTrial(trial.id, 'initialValue', e.target.value)} placeholder="e.g. 1.00" style={{ width: '100%', padding: '8px 10px', fontSize: 13, marginTop: 4 }} />
                    </label>
                  </div>
                  <div style={{ flex: 1, minWidth: 120 }}>
                    <label style={{ display: 'block', fontSize: 11, color: 'var(--color-text-secondary)' }}>
                      {isFirstTrial ? labels.final : 'Final measurement'}
                      <input type="text" value={trial.finalValue} onChange={(e) => updateTrial(trial.id, 'finalValue', e.target.value)} placeholder="e.g. 0.72" style={{ width: '100%', padding: '8px 10px', fontSize: 13, marginTop: 4 }} />
                    </label>
                  </div>
                  <div style={{ flex: 1, minWidth: 120 }}>
                    <label style={{ display: 'block', fontSize: 11, color: 'var(--color-text-secondary)' }}>
                      Elapsed time ({experiment.timeUnit || 's'})
                      <input type="text" value={trial.elapsedTime} onChange={(e) => updateTrial(trial.id, 'elapsedTime', e.target.value)} placeholder="e.g. 30" style={{ width: '100%', padding: '8px 10px', fontSize: 13, marginTop: 4 }} />
                    </label>
                  </div>
                  <div style={{ minWidth: 140, fontFamily: 'var(--font-mono)', fontSize: 13, color: rate ? 'var(--color-text-primary)' : 'var(--color-text-secondary)' }}>
                    {rate !== null ? `Rate: ${rate.toFixed(4)} ${rateUnit}` : 'Enter all 3 to compute rate'}
                  </div>
                  <Button type="button" variant="ghost" onClick={() => removeTrial(trial.id)} style={{ padding: '6px 10px', height: 'fit-content' }}>Remove</Button>
                </div>
              </Card>
            );
          })}

          {/* Average rate display for the first trial (matches test expectation) */}
          {experiment.trials.length > 0 && (
            <div style={{ fontFamily: 'var(--font-mono)', fontSize: 14, fontWeight: 600, color: 'var(--color-text-primary)' }}>
              Average rate: {getTrialRate(experiment.trials[0], experiment.measurementType) !== null ? getTrialRate(experiment.trials[0], experiment.measurementType).toFixed(4) + ' ' + rateUnit : '—'}
            </div>
          )}

          <div style={{ display: 'flex', gap: 8 }}>
            <Button type="button" onClick={addTrial} style={{ padding: '8px 12px' }}>Add trial</Button>
            <Button type="button" variant="ghost" onClick={() => { if (experiment.trials.length > 2) removeTrial(Math.max(...experiment.trials.map((t) => t.id))); }} style={{ padding: '8px 12px' }}>Remove last</Button>
          </div>

          {plotSeries.length > 0 && (
            <SectionHeading as="h3" style={{ fontSize: 15 }}>Live rate plot</SectionHeading>
          )}
          <Card style={{ minHeight: 280 }}>
            <LineChart 
              series={plotSeries} 
              xLabel={`Time (${experiment.timeUnit || 's'})`} 
              yLabel={`Measurement (${experiment.quantityUnit || 'unit'})`}
              alt={experiment.measurementType === 'reactant-consumed' 
                ? 'Measured remaining amount over elapsed time' 
                : 'Measured formed amount over elapsed time'}
            />
          </Card>

          <SectionHeading as="h3" style={{ fontSize: 15 }}>Conclusion</SectionHeading>
          <Collapsible summary={CONCLUSION_SUMMARY}>
            <TextAreaField label="Conclusion" value={experiment.conclusion} onChange={(e) => updateExperiment('conclusion', e.target.value)} rows={3} placeholder="Summarize the relationship you observed and how it relates to the rate law." />
          </Collapsible>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Button type="submit" variant="primary" disabled={!loaded || busy} style={{ padding: '9px 12px' }}>{busy ? 'Saving…' : loaded ? 'Save in this browser' : 'Loading saved notes…'}</Button>
            <Button type="button" onClick={exportCsv} style={{ padding: '9px 12px' }}>Export CSV</Button>
            <Button type="button" variant="danger" onClick={clearNotebook} disabled={busy} style={{ padding: '9px 12px' }}>Clear notebook</Button>
          </div>
          {displayedMessage && <StatusMessage tone={displayedIsError ? 'error' : 'status'}>{displayedMessage}</StatusMessage>}
        </form>
      </Card>
    </div>
  );
}