-- Phase 4: account sync for local-first practice data.
-- One row per user/event-code/tool/season; RLS is the only access guard.
-- Apply with the Supabase SQL editor or Supabase CLI against the target project.

create extension if not exists pgcrypto with schema extensions;

create table if not exists public.practice_records (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  event_id text not null,
  kind text not null,
  season_year integer not null,
  data jsonb not null,
  client_updated_at timestamptz not null,
  updated_at timestamptz not null default now(),
  constraint practice_records_unique_scope unique (user_id, event_id, kind, season_year),
  constraint practice_records_nonempty_scope check (char_length(event_id) > 0 and char_length(kind) > 0),
  constraint practice_records_data_shape check (jsonb_typeof(data) in ('array', 'object'))
);

create index if not exists practice_records_user_event_season_idx
  on public.practice_records (user_id, event_id, season_year);

create or replace function public.set_practice_records_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists practice_records_set_updated_at on public.practice_records;
create trigger practice_records_set_updated_at
  before update on public.practice_records
  for each row execute function public.set_practice_records_updated_at();

alter table public.practice_records enable row level security;

revoke all on table public.practice_records from anon;
grant select, insert, update, delete on table public.practice_records to authenticated;

drop policy if exists practice_records_select_own on public.practice_records;
create policy practice_records_select_own
  on public.practice_records for select to authenticated
  using (auth.uid() = user_id);

drop policy if exists practice_records_insert_own on public.practice_records;
create policy practice_records_insert_own
  on public.practice_records for insert to authenticated
  with check (auth.uid() = user_id);

drop policy if exists practice_records_update_own on public.practice_records;
create policy practice_records_update_own
  on public.practice_records for update to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists practice_records_delete_own on public.practice_records;
create policy practice_records_delete_own
  on public.practice_records for delete to authenticated
  using (auth.uid() = user_id);
