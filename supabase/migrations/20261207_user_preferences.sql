-- User preferences table for storing profile, theme, tool settings, etc.
-- One row per user, upsert on conflict

create table if not exists public.user_preferences (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  -- Profile data
  display_name text default 'Guest',
  level text default 'regional' check (level in ('regional', 'state', 'national')),
  starred_event_ids text[] default '{}',
  -- UI preferences
  theme text default 'system' check (theme in ('light', 'dark', 'system')),
  -- Tool-specific preferences (JSON for flexibility)
  tool_preferences jsonb default '{}',
  -- General preferences
  preferences jsonb default '{}',
  -- Timestamps
  client_updated_at timestamptz not null,
  updated_at timestamptz not null default now()
);

-- Unique constraint for upsert
create unique index if not exists user_preferences_user_id_key on public.user_preferences (user_id);

-- RLS
alter table public.user_preferences enable row level security;

create policy "Users can view their own preferences"
  on public.user_preferences for select
  using (auth.uid() = user_id);

create policy "Users can insert their own preferences"
  on public.user_preferences for insert
  with check (auth.uid() = user_id);

create policy "Users can update their own preferences"
  on public.user_preferences for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "Users can delete their own preferences"
  on public.user_preferences for delete
  using (auth.uid() = user_id);

-- Trigger for updated_at
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

create trigger set_user_preferences_updated_at
  before update on public.user_preferences
  for each row execute function public.set_updated_at();