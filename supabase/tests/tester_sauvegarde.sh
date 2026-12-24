#!/usr/bin/env bash
# Test de la sauvegarde puis de la restauration, sur deux bases Postgres jetables qui imitent
# Supabase : la base « source » (compte A) est sauvegardée, puis restaurée dans la base « cible »
# sous un autre compte (B). Les données (fictives) doivent être identiques, au compte près.
set -euo pipefail
RACINE=$(pwd)
BIN=$(ls -d /usr/lib/postgresql/*/bin | sort -V | tail -1)
DIR=$(mktemp -d)
chown -R postgres "$DIR" 2>/dev/null || true
run() { if [ "$(id -u)" = 0 ]; then su postgres -s /bin/bash -c "$*"; else bash -c "$*"; fi; }
trap 'run "\"$BIN/pg_ctl\" -D \"$DIR/data\" stop -m fast" >/dev/null 2>&1 || true; rm -rf "$DIR"' EXIT
run "'$BIN/initdb' -D '$DIR/data' -U postgres -A trust >/dev/null"
run "'$BIN/pg_ctl' -D '$DIR/data' -o '-p 54330 -k $DIR' -l '$DIR/log' start -w >/dev/null"
URL="postgresql://postgres@localhost:54330"
P() { "$BIN/psql" "$URL/$1" -q -v ON_ERROR_STOP=1 "${@:2}"; }
P postgres -c 'create database source' -c 'create database cible'
for b in source cible; do
  P "$b" -f "$RACINE/supabase/tests/imitation_supabase.sql" -f "$RACINE/supabase/migrations/001_chiave.sql" >/dev/null 2>&1
done
A=11111111-1111-1111-1111-111111111111
B=22222222-2222-2222-2222-222222222222
P source <<SQL
insert into auth.users values ('$A');
insert into public.coffre (user_id, compteur, id_cle, sel, kdf, cle_mm, iv_mm, sel_secours, cle_secours, iv_secours, verificateur, iv_verif, cree_le, modifie_le)
  values ('$A', 3, 'cccccccc-0000-0000-0000-000000000001', 'SEL', '{"algo":"argon2id","memoireKio":65536,"iterations":3,"parallelisme":1}', 'CM', 'IVM', 'SS', 'CS', 'IVS', 'V', 'IVV', now(), now());
insert into public.elements (id, user_id, type, id_cle, contenu, iv, version, cree_le, modifie_le)
  select gen_random_uuid(), '$A', 'identifiant', 'cccccccc-0000-0000-0000-000000000001', 'CHIFFRE-' || g, 'IV-' || g, 1 + g % 3, now(), now()
  from generate_series(1, 120) g;
insert into public.elements (id, user_id, type, id_cle, contenu, iv, version, cree_le, modifie_le, supprime)
  values (gen_random_uuid(), '$A', 'note', 'cccccccc-0000-0000-0000-000000000001', 'TOMBE', 'IV', 4, now(), now(), true);
insert into public.historique (id, element_id, user_id, version, contenu, iv, cree_le)
  select gen_random_uuid(), id, '$A', 1, 'ANCIEN-' || contenu, iv, now() from public.elements where not supprime limit 30;
SQL
mkdir -p "$DIR/sauvegardes"
CHIAVE_DB_URL="$URL/source" PG_DUMP="$BIN/pg_dump" bash sauvegarde/sauvegarder.sh "$DIR/sauvegardes"
FICHIER=$(ls "$DIR"/sauvegardes/chiave_*.sql.gz)
P cible -c "insert into auth.users values ('$B')"
CHIAVE_DB_URL="$URL/cible" PSQL="$BIN/psql" bash sauvegarde/restaurer.sh "$FICHIER" "$B"
# Une seconde restauration doit être refusée (coffre non vide).
if CHIAVE_DB_URL="$URL/cible" PSQL="$BIN/psql" bash sauvegarde/restaurer.sh "$FICHIER" "$B" 2>/dev/null; then
  echo "ÉCHEC : la restauration a écrasé un coffre existant" >&2; exit 1
fi
empreinte() {
  P "$1" -At -c "select md5(string_agg(x, '|' order by x)) from (
    select concat_ws(',', compteur, id_cle, sel, kdf::text, cle_mm, iv_mm, sel_secours, cle_secours, iv_secours, verificateur, iv_verif, cree_le, modifie_le) x from public.coffre
    union all select concat_ws(',', id, type, id_cle, contenu, iv, version, cree_le, modifie_le, supprime) from public.elements
    union all select concat_ws(',', id, element_id, version, contenu, iv, cree_le) from public.historique) t"
}
S=$(empreinte source); C=$(empreinte cible)
[ "$S" = "$C" ] || { echo "ÉCHEC : données différentes après restauration" >&2; exit 1; }
[ "$(P cible -At -c "select count(*) from public.elements where user_id <> '$B'")" = 0 ] || { echo "ÉCHEC : compte non remplacé" >&2; exit 1; }
echo "Sauvegarde et restauration : données identiques (121 éléments, 30 versions), restauration sur coffre plein refusée."
