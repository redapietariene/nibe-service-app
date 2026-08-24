-- No user accounts exist yet, so the app talks to Supabase using only the
-- public anon key. Grant that role full access to heat_pump_models until
-- auth is added and this can be scoped per-user.
create policy "Allow anonymous full access to heat_pump_models"
  on public.heat_pump_models
  for all
  to anon
  using (true)
  with check (true);
