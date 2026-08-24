create table public.heat_pump_models (
  article_number text primary key,
  model_name text not null,
  created_at timestamptz not null default now()
);

alter table public.heat_pump_models enable row level security;
