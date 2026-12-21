-- Chiave : schéma Supabase. À exécuter une fois dans l'éditeur SQL du projet.
-- Le serveur ne stocke que du chiffré. En clair : identifiants techniques, dates, type d'élément.
-- Toute ligne n'est lisible et modifiable que par son propriétaire, et seulement après la MFA (aal2).

-- 1. Tables -------------------------------------------------------------------------------

create table if not exists public.coffre (
  user_id       uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  sel           text not null,
  kdf           jsonb not null,
  cle_mm        text not null,
  iv_mm         text not null,
  sel_secours   text not null,
  cle_secours   text not null,
  iv_secours    text not null,
  verificateur  text not null,
  iv_verif      text not null,
  cree_le       timestamptz not null,
  modifie_le    timestamptz not null,
  maj_serveur   timestamptz not null default now()
);

create table if not exists public.elements (
  id            uuid primary key,
  user_id       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  type          text not null check (type in ('identifiant','note','carte','identite','wifi','cle_api')),
  contenu       text not null,
  iv            text not null,
  version       integer not null check (version >= 1),
  cree_le       timestamptz not null,
  modifie_le    timestamptz not null,
  archive       boolean not null default false,
  corbeille_le  timestamptz,
  supprime      boolean not null default false,
  maj_serveur   timestamptz not null default now(),
  -- Une pierre tombale (supprime) ne garde aucun contenu.
  constraint pierre_tombale_vide check (not supprime or (contenu = '' and iv = ''))
);
create index if not exists elements_user_maj on public.elements (user_id, maj_serveur);

create table if not exists public.historique (
  id            uuid primary key,
  element_id    uuid not null references public.elements(id) on delete cascade,
  user_id       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  contenu       text not null,
  iv            text not null,
  cree_le       timestamptz not null,
  maj_serveur   timestamptz not null default now()
);
create index if not exists historique_element on public.historique (element_id);

-- 2. Horodatage serveur et propriétaire immuable --------------------------------------------
-- Ces déclencheurs ne touchent qu'aux dates et à l'identifiant : aucune donnée en clair.

create or replace function public.chiave_horodater() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.user_id is distinct from old.user_id then
    raise exception 'user_id immuable';
  end if;
  new.maj_serveur := now();
  return new;
end $$;

drop trigger if exists horodater on public.coffre;
create trigger horodater before insert or update on public.coffre
  for each row execute function public.chiave_horodater();
drop trigger if exists horodater on public.elements;
create trigger horodater before insert or update on public.elements
  for each row execute function public.chiave_horodater();
drop trigger if exists horodater on public.historique;
create trigger horodater before insert or update on public.historique
  for each row execute function public.chiave_horodater();

-- Un élément ne change jamais de type (le type fait partie des données associées du chiffré).
create or replace function public.chiave_type_fixe() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.type is distinct from old.type or new.id is distinct from old.id then
    raise exception 'type et id immuables';
  end if;
  return new;
end $$;
drop trigger if exists type_fixe on public.elements;
create trigger type_fixe before update on public.elements
  for each row execute function public.chiave_type_fixe();

-- 3. Droits et RLS ------------------------------------------------------------------------

revoke all on public.coffre, public.elements, public.historique from anon, public;
grant select, insert, update on public.coffre to authenticated;
grant select, insert, update on public.elements to authenticated;
grant select, insert, delete on public.historique to authenticated;

alter table public.coffre enable row level security;
alter table public.elements enable row level security;
alter table public.historique enable row level security;
alter table public.coffre force row level security;
alter table public.elements force row level security;
alter table public.historique force row level security;

-- Propriétaire ET session validée par la MFA (niveau aal2).
create or replace function public.chiave_proprietaire(uid uuid) returns boolean
language sql stable set search_path = '' as $$
  select uid = (select auth.uid()) and coalesce((select auth.jwt()) ->> 'aal', '') = 'aal2'
$$;

drop policy if exists coffre_lire on public.coffre;
drop policy if exists coffre_creer on public.coffre;
drop policy if exists coffre_modifier on public.coffre;
create policy coffre_lire on public.coffre for select to authenticated using (public.chiave_proprietaire(user_id));
create policy coffre_creer on public.coffre for insert to authenticated with check (public.chiave_proprietaire(user_id));
create policy coffre_modifier on public.coffre for update to authenticated
  using (public.chiave_proprietaire(user_id)) with check (public.chiave_proprietaire(user_id));

drop policy if exists elements_lire on public.elements;
drop policy if exists elements_creer on public.elements;
drop policy if exists elements_modifier on public.elements;
create policy elements_lire on public.elements for select to authenticated using (public.chiave_proprietaire(user_id));
create policy elements_creer on public.elements for insert to authenticated with check (public.chiave_proprietaire(user_id));
create policy elements_modifier on public.elements for update to authenticated
  using (public.chiave_proprietaire(user_id)) with check (public.chiave_proprietaire(user_id));
-- Pas de suppression d'éléments : la corbeille vidée laisse une pierre tombale sans contenu.

drop policy if exists historique_lire on public.historique;
drop policy if exists historique_creer on public.historique;
drop policy if exists historique_supprimer on public.historique;
create policy historique_lire on public.historique for select to authenticated using (public.chiave_proprietaire(user_id));
create policy historique_creer on public.historique for insert to authenticated with check (
  public.chiave_proprietaire(user_id)
  and exists (select 1 from public.elements e where e.id = element_id and e.user_id = (select auth.uid()))
);
create policy historique_supprimer on public.historique for delete to authenticated using (public.chiave_proprietaire(user_id));
