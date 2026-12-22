#!/usr/bin/env bash
# Restauration d'une sauvegarde Chiave dans un projet Supabase dont le schéma est déjà en place
# (supabase/migrations/001_chiave.sql exécuté) et dont le compte existe déjà.
# Usage : CHIAVE_DB_URL='postgresql://…' bash restaurer.sh chiave_JJ.MM.AA.sql.gz <uuid-du-compte>
# L'identifiant du compte peut changer (nouveau projet) : les chiffrés n'en dépendent pas.
# Refuse d'écraser : le coffre de destination doit être vide.
set -euo pipefail
: "${CHIAVE_DB_URL:?Variable CHIAVE_DB_URL manquante}"
FICHIER="${1:?Fichier de sauvegarde manquant}"
COMPTE="${2:?Identifiant (uuid) du compte de destination manquant}"
PSQL="${PSQL:-psql}"
[[ "$COMPTE" =~ ^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$ ]] || { echo "uuid invalide" >&2; exit 1; }
{
  echo '\set ON_ERROR_STOP on'
  echo 'begin;'
  echo 'create schema restauration;'
  for t in coffre elements historique; do
    echo "create table restauration.$t (like public.$t);"
  done
  gzip -dc "$FICHIER" | sed -E 's/^COPY public\.(coffre|elements|historique) /COPY restauration.\1 /'
  cat <<SQL
do \$\$ begin
  if not exists (select 1 from auth.users where id = '$COMPTE') then raise exception 'Compte $COMPTE introuvable'; end if;
  if exists (select 1 from public.coffre where user_id = '$COMPTE') or exists (select 1 from public.elements where user_id = '$COMPTE') then
    raise exception 'Le coffre de destination n''est pas vide : restauration refusée.';
  end if;
  if (select count(*) from restauration.coffre) <> 1 then raise exception 'La sauvegarde doit contenir exactement un coffre'; end if;
end \$\$;
insert into public.coffre (user_id, compteur, id_cle, sel, kdf, cle_mm, iv_mm, sel_secours, cle_secours, iv_secours, verificateur, iv_verif, cree_le, modifie_le)
  select '$COMPTE', compteur, id_cle, sel, kdf, cle_mm, iv_mm, sel_secours, cle_secours, iv_secours, verificateur, iv_verif, cree_le, modifie_le from restauration.coffre;
insert into public.elements (id, user_id, type, id_cle, contenu, iv, version, cree_le, modifie_le, supprime)
  select id, '$COMPTE', type, id_cle, contenu, iv, version, cree_le, modifie_le, supprime from restauration.elements;
insert into public.historique (id, element_id, user_id, version, contenu, iv, cree_le)
  select id, element_id, '$COMPTE', version, contenu, iv, cree_le from restauration.historique;
\\o /dev/stderr
select (select count(*) from public.elements where user_id = '$COMPTE') as elements_restaures,
       (select count(*) from public.historique where user_id = '$COMPTE') as versions_restaurees;
drop schema restauration cascade;
commit;
SQL
} | "$PSQL" "$CHIAVE_DB_URL" -q -o /dev/null
echo "Restauration terminée. Ouvrez Chiave, connectez-vous et déverrouillez avec votre mot de passe maître."
