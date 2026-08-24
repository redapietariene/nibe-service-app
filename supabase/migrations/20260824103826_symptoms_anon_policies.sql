-- No user accounts exist yet, so the app talks to Supabase using only the
-- public anon key. Grant that role full access to symptoms until auth is
-- added and this can be scoped per-user.
create policy "Allow anonymous full access to symptoms"
  on public.symptoms
  for all
  to anon
  using (true)
  with check (true);
