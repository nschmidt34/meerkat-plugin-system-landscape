#!/bin/bash
# Entfernt Programm und Dienst der Laborkarte. Die eigene Einrichtung unter ~/.config/laborkarte/ bleibt erhalten.
#   bash deploy/uninstall.sh      (liegt auch unter ~/.local/opt/laborkarte/deploy/)
#
# Rueckgabewerte: 0 entfernt (oder war nicht installiert) · 1 unerwarteter Fehler · 2 falscher Aufruf
#   3 fremde Installation, nichts angefasst · 5 Dienstverwalter nicht erreichbar, nichts angefasst
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)" || exit 1
[ -f "$HERE/common.sh" ] || { echo "Laborkarte: Paket unvollstaendig, es fehlt $HERE/common.sh" >&2; exit 5; }
. "$HERE/common.sh"

case "${1:-}" in
  "") ;;
  -h|--help) sed -n '2,7p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; exit 0 ;;
  *) die $E_USAGE "Unbekannte Angabe: $1 (das Skript braucht keine)" ;;
esac

if [ ! -e "$DST" ] && [ ! -e "$UNIT" ] && [ ! -e "$KIOSK" ]; then
  say "Die Laborkarte ist nicht installiert. Nichts zu tun."
  exit 0
fi
refuse_foreign
if [ -e "$UNIT" ]; then
  have_user_systemd || die $E_PREREQ "Kein systemd-Benutzerdienstverwalter erreichbar (systemctl --user)." "Es wurde nichts geändert."
  systemctl --user disable --now "$NAME.service" >/dev/null 2>&1 || systemctl --user stop "$NAME.service"
  rm -f "$UNIT"
  systemctl --user daemon-reload
  systemctl --user reset-failed "$NAME.service" 2>/dev/null || true
fi
rm -f "$KIOSK"
rm -rf "$HOME/.cache/$NAME-kiosk" "$DST"

say "Laborkarte entfernt."
if [ -d "$CONF_DIR" ]; then say "Deine Einrichtung bleibt erhalten: $CONF_DIR"; fi
