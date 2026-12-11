-- Ngèyeen : schéma Supabase.
-- Chaque enregistrement (personne, union, filiation, photo) est une ligne indépendante,
-- privée à son propriétaire grâce à la sécurité au niveau des lignes (RLS).

create table if not exists public.records (
  user_id    uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  store      text        not null check (store in ('persons', 'unions', 'filiations', 'photos')),
  id         text        not null,
  data       jsonb       not null,
  purged     boolean     not null default false,   -- pierre tombale : suppression définitive propagée aux autres appareils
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

drop policy if exists "records: lecture par le propriétaire"      on public.records;
drop policy if exists "records: ajout par le propriétaire"        on public.records;
drop policy if exists "records: modification par le propriétaire" on public.records;
drop policy if exists "records: suppression par le propriétaire"  on public.records;
create policy "records: lecture par le propriétaire"      on public.records for select to authenticated using ((select auth.uid()) = user_id);
create policy "records: ajout par le propriétaire"        on public.records for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "records: modification par le propriétaire" on public.records for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "records: suppression par le propriétaire"  on public.records for delete to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "état: accès par le propriétaire" on public.user_state;
create policy "état: accès par le propriétaire" on public.user_state for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- Aucun accès anonyme.
revoke all on public.records    from anon;
revoke all on public.user_state from anon;

-- Synchronisation en direct entre appareils.
do $$ begin
  alter publication supabase_realtime add table public.records;
exception when duplicate_object then null; end $$;
