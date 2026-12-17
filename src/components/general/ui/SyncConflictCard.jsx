import { Button, Card, SectionHeading } from './primitives.jsx';

const BODY = {
  ownerless: "This browser's saved work is not linked to an account. Choose whether to back it up here or use the account copy.",
  foreign: "This browser's saved work is linked to a different account. Sign in as that account to sync it, or keep the account copy here.",
  divergent: 'This browser and your account have different copies. The chosen copy replaces both.'
};

/**
 * Shared conflict prompt for `usePracticeSync` consumers. A conflict is never
 * resolved automatically: the student picks which copy replaces both stores,
 * or merges them when the payload shape supports it.
 */
export default function SyncConflictCard({
  conflict,
  busy,
  onResolve,
  title,
  keepLocalLabel = 'Keep this browser',
  keepAccountLabel = 'Keep account',
  mergeLabel = 'Merge both'
}) {
  if (!conflict) return null;
  const body = conflict.reason === 'ownership-conflict'
    ? (conflict.canKeepLocal ? BODY.ownerless : BODY.foreign)
    : BODY.divergent;
  return (
    <Card role="group" aria-label="Resolve account sync conflict" style={{ display: 'grid', gap: 10, borderColor: 'var(--color-border-danger)' }}>
      <SectionHeading as="h3" style={{ fontSize: 15 }}>{title}</SectionHeading>
      <p style={{ margin: 0, color: 'var(--color-text-secondary)', fontSize: 12, lineHeight: 1.5 }}>{body}</p>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {conflict.canKeepLocal !== false && (
          <Button onClick={() => onResolve('keep-local')} disabled={busy}>{keepLocalLabel}</Button>
        )}
        <Button onClick={() => onResolve('keep-account')} disabled={busy}>{keepAccountLabel}</Button>
        {conflict.canMerge && (
          <Button onClick={() => onResolve('merge')} disabled={busy} variant="outline">{mergeLabel}</Button>
        )}
      </div>
    </Card>
  );
}
