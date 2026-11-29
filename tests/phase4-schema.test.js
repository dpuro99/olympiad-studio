import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const migration = readFileSync(
  new URL('../supabase/migrations/20261129090000_practice_records.sql', import.meta.url),
  'utf8'
);
const verification = readFileSync(
  new URL('../supabase/RLS_VERIFICATION.md', import.meta.url),
  'utf8'
);

test('practice_records migration defines the full tool/season row shape', () => {
  assert.match(migration, /create table if not exists public\.practice_records/);
  for (const column of [
    'id uuid primary key',
    'user_id uuid not null references auth.users(id) on delete cascade',
    'event_id text not null',
    'kind text not null',
    'season_year integer not null',
    'data jsonb not null',
    'client_updated_at timestamptz not null',
    'updated_at timestamptz not null default now()'
  ]) {
    assert.ok(migration.includes(column), `migration needs column definition: ${column}`);
  }
  assert.match(migration, /unique \(user_id, event_id, kind, season_year\)/);
  assert.match(migration, /jsonb_typeof\(data\) in \('array', 'object'\)/);
  assert.match(migration, /create index if not exists practice_records_user_event_season_idx/);
  assert.match(migration, /before update on public\.practice_records/);
});

test('RLS is the only guard on practice_records', () => {
  assert.match(migration, /alter table public\.practice_records enable row level security/);
  assert.match(migration, /revoke all on table public\.practice_records from anon/);
  assert.match(migration, /grant select, insert, update, delete on table public\.practice_records to authenticated/);

  for (const command of ['select', 'insert', 'update', 'delete']) {
    assert.match(
      migration,
      new RegExp(`create policy practice_records_${command}_own[\\s\\S]*?auth\\.uid\\(\\) = user_id`),
      `${command} policy must restrict to the row owner`
    );
  }
  // select/insert/delete have one owner check; update has both USING and WITH CHECK.
  assert.equal((migration.match(/auth\.uid\(\) = user_id/g) || []).length, 5);
  assert.doesNotMatch(migration, /service_role/i);
});

test('verification checklist covers owner, anon, other-user and upsert checks', () => {
  for (const heading of [
    'Structural check',
    'RLS check with real user UUIDs',
    'Anonymous role cannot read or write',
    'Another signed-in user cannot read or write user A\'s row',
    'Upsert identity check'
  ]) {
    assert.ok(verification.includes(heading), `checklist needs: ${heading}`);
  }
  assert.match(verification, /set local role anon/);
  assert.match(verification, /set local role authenticated/);
  assert.match(verification, /on conflict \(user_id, event_id, kind, season_year\)/);
  assert.doesNotMatch(verification, /service_role_key|postgres:\/\//i);
});
