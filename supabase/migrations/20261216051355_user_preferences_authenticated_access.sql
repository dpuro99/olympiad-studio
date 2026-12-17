revoke all on table public.user_preferences from public, anon, authenticated;
grant select, insert, update on table public.user_preferences to authenticated;

alter policy "Users can view their own preferences"
  on public.user_preferences to authenticated;

alter policy "Users can insert their own preferences"
  on public.user_preferences to authenticated;

alter policy "Users can update their own preferences"
  on public.user_preferences to authenticated;

alter policy "Users can delete their own preferences"
  on public.user_preferences to authenticated;