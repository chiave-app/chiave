#!/usr/bin/env bash
# Sauvegarde des données chiffrées de Chiave (tables coffre, elements, historique).
# Usage : CHIAVE_DB_URL='postgresql://…' bash sauvegarder.sh [dossier]
# Le fichier produit ne contient que du chiffré : sans le mot de passe maître ou le kit de
# secours, il est illisible. Il ne contient ni mot de passe de connexion ni compte Supabase.
set -euo pipefail
: "${CHIAVE_DB_URL:?Variable CHIAVE_DB_URL manquante (chaîne de connexion « Session pooler »)}"
DOSSIER="${1:-sauvegardes}"
PG_DUMP="${PG_DUMP:-pg_dump}"
mkdir -p "$DOSSIER"
FICHIER="$DOSSIER/chiave_$(date -u +%d.%m.%y).sql.gz"
"$PG_DUMP" "$CHIAVE_DB_URL" --data-only --no-owner --no-privileges \
  --table=public.coffre --table=public.elements --table=public.historique | gzip -9 > "$FICHIER.tmp"
# Contrôle : le fichier doit contenir le coffre, sinon on garde l'ancienne sauvegarde.
if ! gzip -dc "$FICHIER.tmp" | grep -c '^COPY public.coffre' > /dev/null; then
  rm -f "$FICHIER.tmp"
  echo "Sauvegarde vide ou invalide : rien n'est remplacé." >&2
  exit 1
fi
mv "$FICHIER.tmp" "$FICHIER"
LIGNES=$(gzip -dc "$FICHIER" | awk '/^COPY public.elements/{f=1;next} /^\\\./{f=0} f' | wc -l)
echo "Sauvegarde écrite : $FICHIER ($LIGNES élément(s), chiffrés)."
