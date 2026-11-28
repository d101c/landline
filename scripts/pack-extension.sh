#!/usr/bin/env bash
# Fabrique l'archive de l'extension, telle qu'elle serait envoyée.
#
#   scripts/pack-extension.sh [dossier de sortie]     (défaut : ./dist)
#
# L'archive ne contient que extension/ : ni l'assistant système, ni
# l'installateur du moteur (installer/), ni rien des essais (tools/, tests/).
# Rien n'est installé.
set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT="${1:-$REPO/dist}"
mkdir -p "$OUT"

[ ! -e "$REPO/extension/helper" ] || { echo "extension/helper ne doit pas exister" >&2; exit 1; }

gnome-extensions pack "$REPO/extension" \
    --extra-source=lib --extra-source=icons --extra-source=illustrations \
    --extra-source=stylesheet-light.css --extra-source=LICENSE \
    --force --out-dir "$OUT"
ZIP="$OUT/landline@d101c.github.io.shell-extension.zip"
# Rien d'exécutable dans l'archive : du GJS, des feuilles de style, des
# dessins, le schéma, la fiche et la licence, et rien d'autre.
extra="$(unzip -Z1 "$ZIP" | grep -Ev '/$|\.(js|css|svg)$|^metadata\.json$|^schemas/[^/]+\.(xml|compiled)$|^LICENSE$' || true)"
[ -z "$extra" ] || { printf 'fichiers inattendus dans l\047archive :\n%s\n' "$extra" >&2; exit 1; }
# L'extension n'installe pas le moteur et ne lance pas systemctl.
if unzip -p "$ZIP" '*.js' | grep -Eq "'systemctl'|/bin/sh|gi://Soup\?version=3\.0.*engine|GnomeAutoar"; then
    echo "l'archive contient encore de quoi installer ou lancer le moteur" >&2
    exit 1
fi
ls -l "$ZIP"
