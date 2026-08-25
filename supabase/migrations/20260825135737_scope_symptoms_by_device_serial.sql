-- Symptoms are now tracked per heat pump device instead of as one global
-- checklist. Scoped by serial number (not the app's local device-tab id)
-- since serial number is the one identifier that actually names a specific
-- physical unit, matching how heat_pump_models is keyed by article number.
-- Nullable so this isn't a destructive migration: pre-existing unscoped
-- rows are simply orphaned (no longer matched by any device) rather than
-- deleted outright.
alter table public.symptoms add column serial_number text;
