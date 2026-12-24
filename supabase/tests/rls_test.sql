-- Test d'isolation RLS sur un Postgres local qui imite Supabase (schéma auth, rôles, jeton JWT).
-- Lancer : bash supabase/tests/tester_rls.sh
\set ON_ERROR_STOP on

\ir imitation_supabase.sql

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
insert into public.coffre (compteur, id_cle, sel, kdf, cle_mm, iv_mm, sel_secours, cle_secours, iv_secours, verificateur, iv_verif, cree_le, modifie_le)
  values (1, 'cccccccc-0000-0000-0000-000000000001', 's', '{}', 'c', 'i', 's2', 'c2', 'i2', 'v', 'iv', now(), now());
insert into public.elements (id, type, id_cle, contenu, iv, version, cree_le, modifie_le)
  values ('aaaaaaaa-0000-0000-0000-000000000001', 'identifiant', 'cccccccc-0000-0000-0000-000000000001', 'CHIFFRE', 'IV', 1, now(), now());
insert into public.historique (id, element_id, version, contenu, iv, cree_le)
  values ('bbbbbbbb-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 1, 'ANCIEN', 'IV', now());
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
    insert into public.elements (id, user_id, type, id_cle, contenu, iv, version, cree_le, modifie_le)
      values ('aaaaaaaa-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'note', 'cccccccc-0000-0000-0000-000000000001', 'X', 'IV', 1, now(), now());
    raise exception 'B a pu écrire au nom de A';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.historique (id, element_id, version, contenu, iv, cree_le)
      values ('bbbbbbbb-0000-0000-0000-000000000009', 'aaaaaaaa-0000-0000-0000-000000000001', 1, 'X', 'IV', now());
    raise exception 'B a pu ajouter de l''historique à un élément de A';
  exception when insufficient_privilege or foreign_key_violation then null;
  end;
  -- Même identifiant d'élément que A : possible, la clé est composée (pas de collision entre comptes).
  insert into public.elements (id, type, id_cle, contenu, iv, version, cree_le, modifie_le)
    values ('aaaaaaaa-0000-0000-0000-000000000001', 'note', 'cccccccc-0000-0000-0000-000000000002', 'B', 'IV', 1, now(), now());
  assert (select count(*) from public.elements) = 1, 'B ne voit que son propre élément';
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
    update public.elements set version = 1, contenu = 'ANCIEN' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
    raise exception 'retour à une version antérieure accepté';
  exception when raise_exception then
    if sqlerrm not like '%version%' then raise; end if;
  end;
  begin
    update public.coffre set compteur = 1, cle_mm = 'ANCIENNE';
    raise exception 'retour à un compteur antérieur accepté';
  exception when raise_exception then
    if sqlerrm not like '%compteur%' then raise; end if;
  end;
  -- Mise à jour conditionnelle par version (utilisée pour détecter les conflits).
  update public.elements set version = 2, contenu = 'C2' where id = 'aaaaaaaa-0000-0000-0000-000000000001' and version = 1;
  assert (select version from public.elements) = 2, 'mise à jour conditionnelle';
  update public.coffre set compteur = 2 where compteur = 1;
  assert (select compteur from public.coffre) = 2, 'mise à jour conditionnelle du coffre';
  update public.elements set contenu = 'TOMBE', supprime = true, version = 3 where id = 'aaaaaaaa-0000-0000-0000-000000000001';
  delete from public.historique where element_id = 'aaaaaaaa-0000-0000-0000-000000000001';
  assert (select count(*) from public.historique) = 0, 'A peut purger son historique';
end $$;
reset role;

-- Droits effectifs : ni DELETE ni TRUNCATE sur les éléments et le coffre, même accordés par défaut.
do $$ begin
  assert not has_table_privilege('authenticated', 'public.elements', 'DELETE'), 'DELETE accordé sur elements';
  assert not has_table_privilege('authenticated', 'public.elements', 'TRUNCATE'), 'TRUNCATE accordé sur elements';
  assert not has_table_privilege('authenticated', 'public.coffre', 'DELETE'), 'DELETE accordé sur coffre';
  assert not has_table_privilege('authenticated', 'public.historique', 'TRUNCATE'), 'TRUNCATE accordé sur historique';
  assert not has_table_privilege('anon', 'public.elements', 'SELECT'), 'anon peut lire elements';
end $$;

\echo 'RLS : tous les contrôles sont passés.'
