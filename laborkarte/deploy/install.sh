#!/bin/bash
# Installiert oder aktualisiert die Laborkarte fuer den aktuellen Benutzer. Fragt nichts, darf beliebig oft laufen:
#   bash deploy/install.sh
# Programm: ~/.local/opt/laborkarte · Dienst: systemd --user "laborkarte" · Seite: http://127.0.0.1:8790/
# Eigene Dateien unter ~/.config/laborkarte/ werden nie ueberschrieben.
#
# Rueckgabewerte: 0 installiert und erreichbar · 1 unerwarteter Fehler · 2 falscher Aufruf
#   3 fremde Installation vorhanden · 4 Port belegt · 5 Voraussetzung fehlt   (bei 2 bis 5 und 7 wurde nichts geaendert)
#   6 installiert, aber der Dienst antwortet nicht · 7 eigene Konfiguration oder Topologie fehlerhaft
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)" || exit 1
[ -f "$HERE/common.sh" ] || { echo "Laborkarte: Paket unvollstaendig, es fehlt $HERE/common.sh" >&2; exit 5; }
. "$HERE/common.sh"
SRC="$(dirname "$HERE")"

case "${1:-}" in
  "") ;;
  -h|--help) sed -n '2,10p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; exit 0 ;;
  *) die $E_USAGE "Unbekannte Angabe: $1 (das Skript braucht keine)" ;;
esac

# ---------------------------------------------------------------- 1. pruefen, ohne etwas zu aendern
[ "$(uname -s)" = Linux ] || die $E_PREREQ "Läuft nur unter Linux."
for f in laborkarte.py lk/main.py web/index.html config/topology.json deploy/laborkarte.service deploy/laborkarte-kiosk deploy/uninstall.sh; do
  [ -f "$SRC/$f" ] || die $E_PREREQ "Paket unvollständig, es fehlt $SRC/$f"
done
PY=/usr/bin/python3
[ -x "$PY" ] || PY="$(command -v python3 || true)"
[ -n "$PY" ] || die $E_PREREQ "Python 3 wurde nicht gefunden."
"$PY" -I -c 'import sys; sys.exit(sys.version_info < (3, 9))' || die $E_PREREQ "Python 3.9 oder neuer wird gebraucht."
have_user_systemd || die $E_PREREQ "Kein systemd-Benutzerdienstverwalter erreichbar (systemctl --user)." \
  "Ohne systemd lässt sich die Karte direkt starten:  python3 $SRC/laborkarte.py"
refuse_foreign

# eigene Konfiguration und Topologie pruefen; liefert "adresse port eigene-topologie-gesetzt"
if ! INFO="$("$PY" -I -B "$SRC/laborkarte.py" --check 2>&1)"; then
  die $E_CONFIG "Die eigene Einrichtung unter $CONF_DIR ist fehlerhaft:" "$INFO" "Es wurde nichts geändert."
fi
read -r BIND PORT OWN_TOPO <<<"$(printf '%s\n' "$INFO" | sed -n 's/^listen=//p')"
[ -n "${PORT:-}" ] || die $E_OTHER "Die Prüfung der Konfiguration lieferte keine Adresse."

PID=0
if systemctl --user is-active --quiet "$NAME.service"; then PID="$(systemctl --user show -p MainPID --value "$NAME.service")"; fi
if ! "$PY" -I -B "$SRC/deploy/portcheck.py" "$PORT" "$PID"; then
  die $E_PORT "Auf Port $PORT läuft bereits ein anderes Programm." "Es wurde nichts geändert." \
    "Anderen Port wählen: \"port\" in $CONF_DIR/config.json eintragen."
fi

# ---------------------------------------------------------------- 2. installieren
cd /                  # auch aus der bisherigen Installation heraus aufrufbar
mkdir -p "$(dirname "$DST")" "$(dirname "$UNIT")" "$(dirname "$KIOSK")" "$CONF_DIR"
NEW="$(mktemp -d "$DST.neu.XXXXXX")"
trap 'rm -rf "$NEW"' EXIT
for item in laborkarte.py lk web config deploy README.md LICENSE; do
  if [ -e "$SRC/$item" ]; then cp -R "$SRC/$item" "$NEW/"; fi
done
find "$NEW" -name __pycache__ -type d -prune -exec rm -rf {} +
printf '%s\n' "$MARK" > "$NEW/.$MARK"
chmod 755 "$NEW"
rm -rf "$DST"
mv "$NEW" "$DST"

sed "s|^ExecStart=/usr/bin/python3 |ExecStart=$PY |" "$DST/deploy/laborkarte.service" > "$UNIT"
chmod 644 "$UNIT"
cp "$DST/deploy/laborkarte-kiosk" "$KIOSK"
chmod 755 "$KIOSK"

TOPO="$CONF_DIR/topology.json"
if [ "$OWN_TOPO" = 0 ] && [ ! -e "$TOPO" ] && [ ! -L "$TOPO" ]; then
  cp "$DST/config/topology.json" "$TOPO"
  say "Start-Topologie angelegt: $TOPO"
fi

systemctl --user daemon-reload
systemctl --user enable "$NAME.service" >/dev/null 2>&1 || say "Hinweis: Der Dienst konnte nicht für den automatischen Start vorgemerkt werden."
systemctl --user reset-failed "$NAME.service" 2>/dev/null || true
systemctl --user restart "$NAME.service" || die $E_START "Der Dienst ließ sich nicht starten:  journalctl --user -u $NAME"

if ! "$PY" -I -B "$DST/deploy/portcheck.py" --wait "$PORT" "$BIND"; then
  die $E_START "Installiert, aber die Seite antwortet nicht auf Port $PORT." "Meldungen:  journalctl --user -u $NAME"
fi

say "Laborkarte läuft: http://127.0.0.1:$PORT/"
say "Eigene Rechner eintragen: $TOPO  (Anleitung: $DST/README.md), danach: systemctl --user restart $NAME"
say "Entfernen: bash $DST/deploy/uninstall.sh"
