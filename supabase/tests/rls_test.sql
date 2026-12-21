-- Test d'isolation RLS sur un Postgres local qui imite Supabase (schéma auth, rôles, jeton JWT).
-- Lancer : bash supabase/tests/tester_rls.sh
\set ON_ERROR_STOP on

-- Imitation minimale de Supabase --------------------------------------------------------
create schema if not exists auth;
create table if not exists auth.users (id uuid primary key);
create or replace function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
$$;
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(auth.jwt() ->> 'sub', '')::uuid
$$;
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
end $$;
grant usage on schema public, auth to anon, authenticated;
grant execute on function auth.jwt(), auth.uid() to anon, authenticated;

\ir ../migrations/001_chiave.sql
-- La migration doit pouvoir être rejouée sans erreur.
\ir ../migrations/001_chiave.sql

insert into auth.users values ('11111111-1111-1111-1111-111111111111'), ('22222222-2222-2222-2222-222222222222');

create or replace function pg_temp.agir(uid text, aal text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'aal', aal)::text, false);
end $$;

-- Compte A (MFA validée) crée son coffre et un élément ---------------------------------
select pg_temp.agir('11111111-1111-1111-1111-111111111111', 'aal2');
set role authenticated;
insert into public.coffre (sel, kdf, cle_mm, iv_mm, sel_secours, cle_secours, iv_secours, verificateur, iv_verif, cree_le, modifie_le)
  values ('s', '{}', 'c', 'i', 's2', 'c2', 'i2', 'v', 'iv', now(), now());
insert into public.elements (id, type, contenu, iv, version, cree_le, modifie_le)
  values ('aaaaaaaa-0000-0000-0000-000000000001', 'identifiant', 'CHIFFRE', 'IV', 1, now(), now());
insert into public.historique (id, element_id, contenu, iv, cree_le)
  values ('bbbbbbbb-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'ANCIEN', 'IV', now());
do $$ begin
  assert (select count(*) from public.elements) = 1, 'A doit voir son élément';
  assert (select count(*) from public.coffre) = 1, 'A doit voir son coffre';
end $$;
reset role;

-- Compte B (MFA validée) : ne voit rien de A et ne peut rien modifier ------------------
select pg_temp.agir('22222222-2222-2222-2222-222222222222', 'aal2');
set role authenticated;
do $$
declare n int;
begin
  assert (select count(*) from public.coffre) = 0, 'B ne doit pas voir le coffre de A';
  assert (select count(*) from public.elements) = 0, 'B ne doit pas voir les éléments de A';
  assert (select count(*) from public.historique) = 0, 'B ne doit pas voir l''historique de A';
  update public.elements set contenu = 'PIRATE' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
  get diagnostics n = row_count;
  assert n = 0, 'B ne doit pas modifier un élément de A';
  update public.coffre set cle_mm = 'PIRATE';
  get diagnostics n = row_count;
  assert n = 0, 'B ne doit pas modifier le coffre de A';
  delete from public.historique;
  get diagnostics n = row_count;
  assert n = 0, 'B ne doit pas supprimer l''historique de A';
  begin
    insert into public.elements (id, user_id, type, contenu, iv, version, cree_le, modifie_le)
      values ('aaaaaaaa-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'note', 'X', 'IV', 1, now(), now());
    raise exception 'B a pu écrire au nom de A';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.historique (id, element_id, contenu, iv, cree_le)
      values ('bbbbbbbb-0000-0000-0000-000000000009', 'aaaaaaaa-0000-0000-0000-000000000001', 'X', 'IV', now());
    raise exception 'B a pu ajouter de l''historique à un élément de A';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

-- Compte A sans MFA (aal1) : aucun accès ---------------------------------------------
select pg_temp.agir('11111111-1111-1111-1111-111111111111', 'aal1');
set role authenticated;
do $$ begin
  assert (select count(*) from public.elements) = 0, 'Sans MFA, aucun élément visible';
  assert (select count(*) from public.coffre) = 0, 'Sans MFA, aucun coffre visible';
end $$;
reset role;

-- Anonyme : aucun droit -------------------------------------------------------------
select pg_temp.agir('', '');
set role anon;
do $$ begin
  begin
    perform 1 from public.elements;
    raise exception 'anon a pu lire elements';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

-- Compte A : règles d'intégrité --------------------------------------------------------
select pg_temp.agir('11111111-1111-1111-1111-111111111111', 'aal2');
set role authenticated;
do $$ begin
  begin
    delete from public.elements;
    raise exception 'suppression directe possible';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.elements set type = 'note' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
    raise exception 'changement de type possible';
  exception when raise_exception then
    if sqlerrm not like '%immuables%' then raise; end if;
  end;
  begin
    update public.elements set supprime = true where id = 'aaaaaaaa-0000-0000-0000-000000000001';
    raise exception 'pierre tombale avec contenu acceptée';
  exception when check_violation then null;
  end;
  -- Mise à jour conditionnelle par version (utilisée pour détecter les conflits).
  update public.elements set version = 2, contenu = 'C2' where id = 'aaaaaaaa-0000-0000-0000-000000000001' and version = 1;
  assert (select version from public.elements) = 2, 'mise à jour conditionnelle';
  update public.elements set contenu = '', iv = '', supprime = true where id = 'aaaaaaaa-0000-0000-0000-000000000001';
  delete from public.historique where element_id = 'aaaaaaaa-0000-0000-0000-000000000001';
  assert (select count(*) from public.historique) = 0, 'A peut purger son historique';
end $$;
reset role;

\echo 'RLS : tous les contrôles sont passés.'
