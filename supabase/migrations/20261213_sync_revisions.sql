-- Phase 4 hardening: server-owned revisions and atomic save RPCs.
--
-- Decisions use the server `revision`, never the client clock. `client_updated_at`
-- stays as the student-facing "saved at" timestamp and as an audit input, but a
-- newer client clock can no longer force an overwrite. The client sends the
-- revision it last saw (`base_revision`, 0 meaning "I expect no row"); the
-- function compares it under a row lock and returns `conflict` instead of
-- writing when another device has moved on.
--
-- Both functions are SECURITY INVOKER with an empty search_path, so the table's
-- RLS policies remain the only access guard and no privileged client exists.

alter table public.practice_records
  add column if not exists revision bigint not null default 1;

alter table public.user_preferences
  add column if not exists revision bigint not null default 1;

create or replace function public.bump_sync_revision()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.revision := coalesce(old.revision, 0) + 1;
  new.updated_at := pg_catalog.now();
  return new;
end;
$$;

drop trigger if exists practice_records_bump_revision on public.practice_records;
create trigger practice_records_bump_revision
  before update on public.practice_records
  for each row execute function public.bump_sync_revision();

drop trigger if exists user_preferences_bump_revision on public.user_preferences;
create trigger user_preferences_bump_revision
  before update on public.user_preferences
  for each row execute function public.bump_sync_revision();

revoke all on function public.bump_sync_revision() from public;

-- One practice record. `p_base_revision` is the revision the client last saw:
-- 0 means "I expect no row yet". A mismatch returns the current account copy so
-- the client can prompt instead of overwriting it.
create or replace function public.save_practice_record(
  p_event_id text,
  p_kind text,
  p_season_year integer,
  p_data jsonb,
  p_client_updated_at timestamptz,
  p_base_revision bigint
)
returns table (
  status text,
  revision bigint,
  payload jsonb,
  client_updated_at timestamptz
)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_stamp timestamptz := coalesce(p_client_updated_at, pg_catalog.now());
  v_row public.practice_records%rowtype;
begin
  if v_user_id is null then
    raise exception 'Account sync requires a signed-in user.' using errcode = '28000';
  end if;

  insert into public.practice_records as r
    (user_id, event_id, kind, season_year, data, client_updated_at)
  values
    (v_user_id, p_event_id, p_kind, p_season_year, p_data, v_stamp)
  on conflict (user_id, event_id, kind, season_year) do nothing
  returning * into v_row;

  if v_row.id is not null then
    return query select 'saved'::text, v_row.revision, v_row.data, v_row.client_updated_at;
    return;
  end if;

  -- The row exists. Lock it so two devices cannot both pass the revision check.
  select * into v_row
  from public.practice_records r
  where r.user_id = v_user_id
    and r.event_id = p_event_id
    and r.kind = p_kind
    and r.season_year = p_season_year
  for update;

  if not found then
    -- Another writer deleted it between the insert attempt and the lock. Ask
    -- the client to reload rather than guess which copy is current.
    return query select 'conflict'::text, null::bigint, null::jsonb, null::timestamptz;
    return;
  end if;

  if v_row.revision is distinct from coalesce(p_base_revision, 0) then
    return query select 'conflict'::text, v_row.revision, v_row.data, v_row.client_updated_at;
    return;
  end if;

  update public.practice_records as r
    set data = p_data,
        client_updated_at = v_stamp
  where r.id = v_row.id
  returning * into v_row;

  return query select 'saved'::text, v_row.revision, v_row.data, v_row.client_updated_at;
end;
$$;

revoke all on function public.save_practice_record(text, text, integer, jsonb, timestamptz, bigint) from public;
grant execute on function public.save_practice_record(text, text, integer, jsonb, timestamptz, bigint) to authenticated;

-- One preferences row per user, same revision contract.
create or replace function public.save_user_preferences(
  p_display_name text,
  p_level text,
  p_starred_event_ids text[],
  p_tool_preferences jsonb,
  p_preferences jsonb,
  p_client_updated_at timestamptz,
  p_base_revision bigint
)
returns table (
  status text,
  revision bigint,
  payload jsonb,
  client_updated_at timestamptz
)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_stamp timestamptz := coalesce(p_client_updated_at, pg_catalog.now());
  v_row public.user_preferences%rowtype;
begin
  if v_user_id is null then
    raise exception 'Account sync requires a signed-in user.' using errcode = '28000';
  end if;

  insert into public.user_preferences as p
    (user_id, display_name, level, starred_event_ids, tool_preferences, preferences, client_updated_at)
  values (
    v_user_id,
    coalesce(nullif(pg_catalog.btrim(p_display_name), ''), 'Guest'),
    coalesce(p_level, 'regional'),
    coalesce(p_starred_event_ids, '{}'::text[]),
    coalesce(p_tool_preferences, '{}'::jsonb),
    coalesce(p_preferences, '{}'::jsonb),
    v_stamp
  )
  on conflict (user_id) do nothing
  returning * into v_row;

  if v_row.id is not null then
    return query select
      'saved'::text,
      v_row.revision,
      to_jsonb(v_row) - 'id' - 'user_id' - 'updated_at',
      v_row.client_updated_at;
    return;
  end if;

  select * into v_row
  from public.user_preferences p
  where p.user_id = v_user_id
  for update;

  if not found then
    return query select 'conflict'::text, null::bigint, null::jsonb, null::timestamptz;
    return;
  end if;

  if v_row.revision is distinct from coalesce(p_base_revision, 0) then
    return query select
      'conflict'::text,
      v_row.revision,
      to_jsonb(v_row) - 'id' - 'user_id' - 'updated_at',
      v_row.client_updated_at;
    return;
  end if;

  update public.user_preferences as p
    set display_name = coalesce(nullif(pg_catalog.btrim(p_display_name), ''), 'Guest'),
        level = coalesce(p_level, 'regional'),
        starred_event_ids = coalesce(p_starred_event_ids, '{}'::text[]),
        tool_preferences = coalesce(p_tool_preferences, '{}'::jsonb),
        preferences = coalesce(p_preferences, '{}'::jsonb),
        client_updated_at = v_stamp
  where p.user_id = v_user_id
  returning * into v_row;

  return query select
    'saved'::text,
    v_row.revision,
    to_jsonb(v_row) - 'id' - 'user_id' - 'updated_at',
    v_row.client_updated_at;
end;
$$;

revoke all on function public.save_user_preferences(text, text, text[], jsonb, jsonb, timestamptz, bigint) from public;
grant execute on function public.save_user_preferences(text, text, text[], jsonb, jsonb, timestamptz, bigint) to authenticated;
