# `practice_records` schema + RLS verification

Migration: `supabase/migrations/20261129090000_practice_records.sql`.

This file is a checklist, not an executable migration. Run the migration in the target Supabase project first. Do not paste service-role keys or DB passwords into chat, docs, `.env`, or source.

## 1. Structural check

Run in the SQL editor (editor runs as a privileged role, so this checks shape only):

```sql
select column_name, data_type, is_nullable
from information_schema.columns
where table_schema = 'public' and table_name = 'practice_records'
order by ordinal_position;

select conname, pg_get_constraintdef(oid)
from pg_constraint
where conrelid = 'public.practice_records'::regclass
order by conname;

select policyname, cmd, roles, qual, with_check
from pg_policies
where schemaname = 'public' and tablename = 'practice_records'
order by policyname;

select relrowsecurity
from pg_class
where oid = 'public.practice_records'::regclass;
```

Expected:

- Columns: `id`, `user_id`, `event_id`, `kind`, `season_year`, `data`, `client_updated_at`, `updated_at`.
- Unique constraint on `(user_id, event_id, kind, season_year)`.
- Check constraints requiring non-empty scope and `data` to be an array or object.
- Four policies: select/insert/update/delete, all restricted to `auth.uid() = user_id`.
- `relrowsecurity` is `true`.

## 2. RLS check with real user UUIDs

Get two real test users from `auth.users` and replace the placeholders below. Run each block separately. Every block starts a transaction and rolls back, so it leaves no data behind.

### Owner can read and write their own row

```sql
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"USER_A_UUID","role":"authenticated"}';

insert into public.practice_records
  (user_id, event_id, kind, season_year, data, client_updated_at)
values
  ('USER_A_UUID', 'electricvehicle-c', 'practice-runs', 2027, '[]'::jsonb, now());

select count(*) as owner_rows from public.practice_records;

update public.practice_records
set data = '[{"label":"test run"}]'::jsonb, client_updated_at = now()
where user_id = 'USER_A_UUID';

select data from public.practice_records;
rollback;
```

Expected: insert succeeds, `owner_rows = 1`, update succeeds.

### Anonymous role cannot read or write

```sql
begin;
set local role anon;
set local request.jwt.claims = '{}';

select * from public.practice_records;

insert into public.practice_records
  (user_id, event_id, kind, season_year, data, client_updated_at)
values
  ('USER_A_UUID', 'electricvehicle-c', 'practice-runs', 2027, '[]'::jsonb, now());
rollback;
```

Expected: both statements fail with permission denied / RLS violation. If the SQL editor reports the privileged role instead, confirm the `set local role` actually applied.

### Another signed-in user cannot read or write user A's row

Replace `USER_B_UUID` with a second real user id. To make the read test meaningful, first insert one row for A in a committed transaction, then run this as B, then delete the A row.

```sql
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"USER_B_UUID","role":"authenticated"}';

select count(*) as other_user_rows from public.practice_records;

insert into public.practice_records
  (user_id, event_id, kind, season_year, data, client_updated_at)
values
  ('USER_A_UUID', 'electricvehicle-c', 'practice-runs', 2027, '[]'::jsonb, now());

update public.practice_records
set data = '[]'::jsonb
where user_id = 'USER_A_UUID';

delete from public.practice_records
where user_id = 'USER_A_UUID';
rollback;
```

Expected: `other_user_rows` sees none of A's rows; insert/update/delete targeting A's `user_id` fail with RLS violations.

## 3. Upsert identity check

The client will use `on conflict (user_id, event_id, kind, season_year)`. Verify that repeating the same owner insert twice produces one row:

```sql
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"USER_A_UUID","role":"authenticated"}';

insert into public.practice_records
  (user_id, event_id, kind, season_year, data, client_updated_at)
values
  ('USER_A_UUID', 'boomilever-c', 'build-log', 2027, '[]'::jsonb, now())
on conflict (user_id, event_id, kind, season_year)
do update set data = excluded.data, client_updated_at = excluded.client_updated_at;

insert into public.practice_records
  (user_id, event_id, kind, season_year, data, client_updated_at)
values
  ('USER_A_UUID', 'boomilever-c', 'build-log', 2027, '[{"mass":12}]'::jsonb, now())
on conflict (user_id, event_id, kind, season_year)
do update set data = excluded.data, client_updated_at = excluded.client_updated_at;

select count(*) as boomilever_rows, data
from public.practice_records
where user_id = 'USER_A_UUID' and event_id = 'boomilever-c' and kind = 'build-log';
rollback;
```

Expected: `boomilever_rows = 1` and the second payload replaced the first.

## 4. Apply gate

Only after all three checks pass: mark the migration applied in whatever migration tracker the project uses, then move to Phase 4 step 2 (EV RunLogger and Boomilever BuildLog) behind the single `practiceStore` boundary. Do not set `requiresAuth: true` for those tools.

## Verified 2026-11-29 (core RLS only)

Migration applied in the Supabase SQL Editor. Observed and rolled back: `relrowsecurity = true`; four policies (`practice_records_delete_own`, `practice_records_insert_own`, `practice_records_select_own`, `practice_records_update_own`); owner insert followed by `select count(*)` returned `owner_rows = 1`; `anon` select failed with `42501: permission denied for table practice_records`; a different authenticated JWT saw `other_rows = 0` and its insert for the owner failed with `new row violates row-level security policy for table "practice_records"`. The generic `GRANT SELECT ... TO anon` hint is intentionally not followed — denying anon is the design.

Section 3 (upsert identity) has **not** been run yet. The unique constraint is present in the applied DDL and guarded by `tests/phase4-schema.test.js`; the first `practiceStore` write path now exists, so run this live `on conflict` round trip in the Supabase SQL Editor before treating account sync as fully verified. The user UUID used for the owner check is deliberately not recorded here.
