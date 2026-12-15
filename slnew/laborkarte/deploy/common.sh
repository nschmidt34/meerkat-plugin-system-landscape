# Gemeinsames von install.sh und uninstall.sh (wird eingelesen, nicht selbst aufgerufen).
set -Eeuo pipefail

NAME=laborkarte
MARK="laborkarte-package"                      # steht in allem, was dieses Paket selbst angelegt hat
DST="$HOME/.local/opt/$NAME"
UNIT="$HOME/.config/systemd/user/$NAME.service"
KIOSK="$HOME/.local/bin/$NAME-kiosk"
CONF_DIR="$HOME/.config/$NAME"

E_OTHER=1; E_USAGE=2; E_FOREIGN=3; E_PORT=4; E_PREREQ=5; E_START=6; E_CONFIG=7

say()  { printf '%s\n' "$*"; }
die()  { local code="$1"; shift; printf 'Laborkarte: %s\n' "$@" >&2; exit "$code"; }
trap 'printf "Laborkarte: unerwarteter Fehler (%s, Zeile %s)\n" "${BASH_SOURCE[0]##*/}" "$LINENO" >&2; exit 1' ERR

# Von einem Programm gestartet fehlt die Variable manchmal, ohne sie findet systemctl --user den Dienstverwalter nicht.
if [ -z "${XDG_RUNTIME_DIR:-}" ] && [ -d "/run/user/$(id -u)" ]; then XDG_RUNTIME_DIR="/run/user/$(id -u)"; export XDG_RUNTIME_DIR; fi

have_user_systemd() { command -v systemctl >/dev/null 2>&1 && systemctl --user show-environment >/dev/null 2>&1; }

ours() { [ -f "$1" ] && [ ! -L "$1" ] && grep -q "$MARK" "$1" 2>/dev/null; }

# Bricht ab, wenn irgendwo unter unseren Namen etwas liegt, das nicht aus diesem Paket stammt. Aendert nichts.
refuse_foreign() {
  if [ -L "$DST" ] || { [ -e "$DST" ] && [ ! -d "$DST" ]; } || { [ -d "$DST" ] && [ -n "$(ls -A "$DST")" ] && ! ours "$DST/.$MARK"; }; then
    die $E_FOREIGN "In $DST liegt bereits etwas, das nicht von diesem Paket stammt." "Es wurde nichts geändert."
  fi
  local f
  for f in "$UNIT" "$KIOSK"; do
    if { [ -e "$f" ] || [ -L "$f" ]; } && ! ours "$f"; then
      die $E_FOREIGN "$f stammt nicht von diesem Paket." "Es wurde nichts geändert."
    fi
  done
  local loaded
  loaded="$(systemctl --user show -p FragmentPath --value "$NAME.service" 2>/dev/null || true)"
  if [ -n "$loaded" ] && [ "$loaded" != /dev/null ] && ! grep -q "$MARK" "$loaded" 2>/dev/null; then
    die $E_FOREIGN "Es gibt schon einen Dienst $NAME aus anderer Quelle: $loaded" "Es wurde nichts geändert."
  fi
}
