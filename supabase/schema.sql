-- Ngèyeen : schéma Supabase. À coller en entier dans SQL Editor, puis « Run ».
-- Chaque enregistrement (personne, union, filiation, photo) est une ligne indépendante,
-- privée à son propriétaire grâce à la sécurité au niveau des lignes (RLS).
-- Le script peut être relancé sans risque : il ne supprime rien.

create table if not exists public.records (
  user_id    uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  store      text        not null check (store in ('persons', 'unions', 'filiations', 'photos')),
  id         text        not null,
  data       jsonb       not null,
  purged     boolean     not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, store, id)
);
create index if not exists records_user_updated on public.records (user_id, updated_at);

create table if not exists public.user_state (
  user_id    uuid        primary key default auth.uid() references auth.users (id) on delete cascade,
  settings   jsonb,
  history    jsonb,
  updated_at timestamptz not null default now()
);

alter table public.records    enable row level security;
alter table public.user_state enable row level security;

-- Seuls les comptes connectés accèdent aux tables, et uniquement à leurs propres lignes.
grant select, insert, update, delete on public.records    to authenticated;
grant select, insert, update, delete on public.user_state to authenticated;
revoke all on public.records    from anon;
revoke all on public.user_state from anon;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'records' and policyname = 'records_proprietaire') then
    create policy records_proprietaire on public.records for all to authenticated
      using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'user_state' and policyname = 'user_state_proprietaire') then
    create policy user_state_proprietaire on public.user_state for all to authenticated
      using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
  end if;
end $$;

-- Synchronisation en direct entre appareils (ignorée si déjà active).
do $$
begin
  alter publication supabase_realtime add table public.records;
exception when others then null;
end $$;
