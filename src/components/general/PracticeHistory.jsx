import { useEffect, useState } from 'react';
import { ACTIVE_SEASON } from '../../seasons/manifest.js';
import { practiceStore } from '../../data/practiceStore.js';
import {
  Card,
  HelpText,
  StatusMessage,
  ToolHeader
} from './ui/primitives.jsx';

const KIND_LABELS = Object.freeze({
  'practice-runs': 'Practice Run Logger',
  'build-log': 'Build/Test Log',
  'reference-sheet': 'Reference Compiler (sheet)',
  'reference-binder': 'Reference Compiler (binder)',
  'notebook': 'Practice Notes',
  'kinetics': 'Kinetics Notebook',
  'gases': 'Gas-Law Notebook',
  'logic-canvas': 'Circuit Canvas',
  'course-geometry': 'Course & Geometry',
  'specimen-cards': 'Mineral ID Key / Specimen Practice'
});

const EVENT_LABELS = Object.freeze({
  'electricvehicle-c': 'Electric Vehicle',
  'boomilever-c': 'Boomilever',
  'anatomy-c': 'Anatomy and Physiology',
  'chemlab-c': 'Chemistry Lab',
  'circuitlab-c': 'Circuit Lab',
  'designergenes-c': 'Designer Genes',
  'dynamicplanet-c': 'Dynamic Planet',
  'rocksandminerals-c': 'Rocks and Minerals',
  'writeitdoit-b': 'Write It, Do It'
});

function formatDateTime(iso) {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString(undefined, {
      year: 'numeric', month: 'short', day: 'numeric',
      hour: '2-digit', minute: '2-digit'
    });
  } catch {
    return iso;
  }
}

export default function PracticeHistory() {
  const [records, setRecords] = useState([]);
  const [status, setStatus] = useState({ message: 'Loading your practice history…', tone: 'status' });
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const result = await practiceStore.listPracticeRecords(ACTIVE_SEASON);
      if (cancelled) return;
      if (!result.ok) {
        if (result.reason === 'unauthenticated') {
          setError('Sign in to view your cross-device practice history.');
        } else {
          setError('Could not load history from your account. Check your connection and try again.');
        }
        setStatus({ message: '', tone: 'status' });
        return;
      }
      setRecords(result.data);
      setStatus({ message: result.data.length === 0 ? 'No account records yet. Practice tools create a backup when you save.' : '', tone: 'status' });
    })();
    return () => { cancelled = true; };
  }, []);

  if (error) {
    return (
      <div style={{ display: 'grid', gap: 14, maxWidth: 800 }}>
        <ToolHeader eyebrow={`Practice History · ${ACTIVE_SEASON.year}`} purpose="Your saved practice records from all devices, newest first." />
        <StatusMessage tone="error">{error}</StatusMessage>
        <Card style={{ padding: 16 }}>
          <HelpText>This view only shows records that were successfully backed up to your account. Local-only work never leaves this browser unless you sign in and save.</HelpText>
        </Card>
      </div>
    );
  }

  return (
    <div style={{ display: 'grid', gap: 14, maxWidth: 900 }}>
      <ToolHeader eyebrow={`Practice History · ${ACTIVE_SEASON.year}`} purpose="Your saved practice records from all devices, newest first. Local-only work is not shown here." />

      {status.message && <StatusMessage tone={status.tone}>{status.message}</StatusMessage>}

      {records.length === 0 ? (
        <Card style={{ padding: 24, textAlign: 'center' }}>
          <HelpText>No account records yet.</HelpText>
          <p style={{ margin: '12px 0 0', color: 'var(--color-text-secondary)', fontSize: 13 }}>
            When you sign in and save in any practice tool, a backup is written here.
            Open a tool, make a change, and save — it will appear in this list.
          </p>
        </Card>
      ) : (
        <Card style={{ padding: 0, overflow: 'hidden' }}>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead>
                <tr style={{ background: 'var(--color-background-tertiary)', textAlign: 'left' }}>
                  <th style={{ padding: '10px 12px', borderBottom: '1px solid var(--color-border-secondary)' }}>Event</th>
                  <th style={{ padding: '10px 12px', borderBottom: '1px solid var(--color-border-secondary)' }}>Tool</th>
                  <th style={{ padding: '10px 12px', borderBottom: '1px solid var(--color-border-secondary)', whiteSpace: 'nowrap' }}>Your edit (client)</th>
                  <th style={{ padding: '10px 12px', borderBottom: '1px solid var(--color-border-secondary)', whiteSpace: 'nowrap' }}>Server receipt</th>
                </tr>
              </thead>
              <tbody>
                {records.map((row, index) => (
                  <tr key={`${row.kind}-${index}`} style={{ borderBottom: index < records.length - 1 ? '1px solid var(--color-border-tertiary)' : 'none' }}>
                    <td style={{ padding: '10px 12px' }}>{EVENT_LABELS[row.event_id] ?? row.event_id}</td>
                    <td style={{ padding: '10px 12px' }}>{KIND_LABELS[row.kind] ?? row.kind}</td>
                    <td style={{ padding: '10px 12px', fontFamily: 'var(--font-mono)', fontSize: 12 }}>{formatDateTime(row.clientUpdatedAt)}</td>
                    <td style={{ padding: '10px 12px', fontFamily: 'var(--font-mono)', fontSize: 12 }}>{formatDateTime(row.updatedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div style={{ padding: 12, borderTop: '1px solid var(--color-border-secondary)', fontSize: 12, color: 'var(--color-text-secondary)' }}>
            {records.length} record{records.length === 1 ? '' : 's'} — newest first. Timestamps are in your browser's timezone.
          </div>
        </Card>
      )}
    </div>
  );
}