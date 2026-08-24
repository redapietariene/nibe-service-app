create table public.symptoms (
  id bigint generated always as identity primary key,
  description text not null
);

alter table public.symptoms enable row level security;
