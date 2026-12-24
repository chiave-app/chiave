-- Chiave : schéma Supabase. À exécuter une fois dans l'éditeur SQL du projet.
-- Le serveur ne stocke que du chiffré. En clair : identifiants techniques, dates, type d'élément.
-- Toute ligne n'est lisible et modifiable que par son propriétaire, et seulement après la MFA (aal2).

-- 1. Tables -------------------------------------------------------------------------------

create table if not exists public.coffre (
  user_id       uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  compteur      integer not null check (compteur >= 1),
  id_cle        uuid not null,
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
  id            uuid not null,
  user_id       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  type          text not null check (type in ('identifiant','note','carte','identite','wifi','cle_api')),
  id_cle        uuid not null,
  contenu       text not null,
  iv            text not null,
  version       integer not null check (version >= 1),
  cree_le       timestamptz not null,
  modifie_le    timestamptz not null,
  -- Archivé et corbeille sont dans le contenu chiffré ; « supprime » marque une pierre tombale,
  -- dont le contenu chiffré confirme la suppression (le serveur ne peut pas l'inventer).
  supprime      boolean not null default false,
  maj_serveur   timestamptz not null default now(),
  -- Clé composée : un identifiant ne peut pas entrer en collision avec celui d'un autre compte.
  primary key (user_id, id)
);
create index if not exists elements_user_maj on public.elements (user_id, maj_serveur);

create table if not exists public.historique (
  id            uuid primary key,
  element_id    uuid not null,
  user_id       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  version       integer not null check (version >= 1),
  contenu       text not null,
  iv            text not null,
  cree_le       timestamptz not null,
  maj_serveur   timestamptz not null default now(),
  foreign key (user_id, element_id) references public.elements (user_id, id) on delete cascade
);
create index if not exists historique_element on public.historique (user_id, element_id);

-- 2. Horodatage serveur et propriétaire immuable --------------------------------------------
-- Ces déclencheurs ne touchent qu'aux dates et à l'identifiant : aucune donnée en clair.

create or replace function public.chiave_horodater() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.user_id is distinct from old.user_id then
    raise exception 'user_id immuable';
  end if;
  -- Heure réelle d'écriture (et non de début de transaction) : la lecture incrémentale s'y fie.
  new.maj_serveur := clock_timestamp();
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

-- Un élément ne change jamais de type (le type fait partie des données associées du chiffré)
-- et sa version ne fait qu'augmenter.
create or replace function public.chiave_type_fixe() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.type is distinct from old.type or new.id is distinct from old.id then
    raise exception 'type et id immuables';
  end if;
  if new.version <= old.version then
    raise exception 'version décroissante refusée';
  end if;
  return new;
end $$;
drop trigger if exists type_fixe on public.elements;
create trigger type_fixe before update on public.elements
  for each row execute function public.chiave_type_fixe();

-- Le compteur de l'enveloppe du coffre ne fait qu'augmenter (pas de retour en arrière).
create or replace function public.chiave_compteur_croissant() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.compteur <= old.compteur then
    raise exception 'compteur du coffre décroissant refusé';
  end if;
  return new;
end $$;
drop trigger if exists compteur_croissant on public.coffre;
create trigger compteur_croissant before update on public.coffre
  for each row execute function public.chiave_compteur_croissant();

-- 3. Droits et RLS ------------------------------------------------------------------------

-- Supabase accorde par défaut tous les droits aux rôles anon et authenticated : on repart de zéro.
revoke all on public.coffre, public.elements, public.historique from anon, authenticated, public;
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
  and exists (select 1 from public.elements e where e.user_id = historique.user_id and e.id = historique.element_id)
);
create policy historique_supprimer on public.historique for delete to authenticated using (public.chiave_proprietaire(user_id));
