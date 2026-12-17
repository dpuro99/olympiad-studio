import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const migration = readFileSync(
  new URL('../supabase/migrations/20261129090000_practice_records.sql', import.meta.url),
  'utf8'
);
const revisions = readFileSync(
  new URL('../supabase/migrations/20261213_sync_revisions.sql', import.meta.url),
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
    'Upsert identity check',
    'Server-owned revision checks'
  ]) {
    assert.ok(verification.includes(heading), `checklist needs: ${heading}`);
  }
  assert.match(verification, /set local role anon/);
  assert.match(verification, /set local role authenticated/);
  assert.match(verification, /on conflict \(user_id, event_id, kind, season_year\)/);
  assert.match(verification, /save_practice_record/);
  assert.match(verification, /save_user_preferences/);
  assert.doesNotMatch(verification, /service_role_key|postgres:\/\//i);
});

test('revisions are server-owned and bump on every update', () => {
  for (const table of ['practice_records', 'user_preferences']) {
    assert.match(
      revisions,
      new RegExp(`alter table public\\.${table}\\s+add column if not exists revision bigint not null default 1`)
    );
    assert.match(
      revisions,
      new RegExp(`create trigger ${table}_bump_revision\\s+before update on public\\.${table}[\\s\\S]*?bump_sync_revision`)
    );
  }
  assert.match(revisions, /new\.revision := coalesce\(old\.revision, 0\) \+ 1/);
  assert.match(revisions, /new\.updated_at := pg_catalog\.now\(\)/);
});

test('save RPCs are invoker-rights, RLS-guarded and revision-checked', () => {
  for (const fn of ['save_practice_record', 'save_user_preferences']) {
    assert.match(revisions, new RegExp(`create or replace function public\\.${fn}\\(`));
    assert.match(revisions, new RegExp(`revoke all on function public\\.${fn}\\([^)]*\\) from public`));
    assert.match(revisions, new RegExp(`grant execute on function public\\.${fn}\\([^)]*\\) to authenticated`));
  }
  assert.equal((revisions.match(/security invoker/g) || []).length, 2);
  for (const fn of ['save_practice_record', 'save_user_preferences']) {
    assert.match(
      revisions,
      new RegExp(`create or replace function public\\.${fn}\\([\\s\\S]*?security invoker\\s+set search_path = ''`)
    );
  }
  assert.equal((revisions.match(/revision is distinct from coalesce\(p_base_revision, 0\)/g) || []).length, 2);
  assert.equal((revisions.match(/return query select\s+'conflict'/g) || []).length, 4);
  assert.equal((revisions.match(/for update/g) || []).length, 2);
  assert.match(revisions, /coalesce\(p_client_updated_at, pg_catalog\.now\(\)\)/);
  assert.doesNotMatch(revisions, /security definer|service_role/i);
});
