#!/usr/bin/env bash
# install.sh — create the dashboard venv (SDNV_VENV, default ~/sdv-venv).
# Emulation prerequisites (Mininet-WiFi, Open vSwitch, Ryu, mosquitto) are Linux-only and not handled yet.
set -euo pipefail
cd "$(dirname "$0")"

VENV="${SDNV_VENV:-$HOME/sdv-venv}"
PYTHON="${PYTHON:-python3}"
PY="$VENV/bin/python"
case "$(uname -s)" in MINGW*|MSYS*|CYGWIN*) PY="$VENV/Scripts/python.exe" ;; esac   # Windows (Git Bash)

"$PYTHON" -c 'import sys; sys.exit(sys.version_info < (3, 8))' || { echo "Python 3.8+ required"; exit 1; }
if ! "$PY" -m pip --version >/dev/null 2>&1; then      # no venv yet, or a failed attempt left one without pip
  "$PYTHON" -m venv "$VENV" || {
    echo "Could not create $VENV. On Ubuntu/Debian/WSL run: sudo apt install python3-venv, then ./install.sh again"
    exit 1
  }
fi
"$PY" -m pip install -q --upgrade pip
"$PY" -m pip install -q -r requirements.txt
echo "venv ready: $VENV"
echo "next: ./run.sh sim"
