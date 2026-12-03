#!/usr/bin/env bash
# A live Obsidian for probing, isolated from any Obsidian the user runs: its own X display
# (Xvfb and a window manager), its own user data (holding only the pinned version's app, with
# updates off), a scratch copy of `test-vault` with the parity-probe plugin enabled, and its own
# CLI socket (`$XDG_RUNTIME_DIR/.obsidian-cli.sock`, which `obsidian-cli` connects to). It runs
# as a transient systemd user unit, so it outlives the shell that started it.
#
#   obsidian-live start           launch (about 10 s); prints the display and vault
#   obsidian-live run CMD...      run CMD with an `obsidian` on PATH that talks to this instance:
#                                   obsidian-live run node --import tsx --conditions=development \
#                                     test/parity/ask.mts '[^1]: def' 'use[^1]'
#   obsidian-live cli ARGS...     the CLI directly (`cli version`, `cli eval code=...`)
#   obsidian-live status | stop
#
# Needs the installer and app that `parity-record` downloads into `.obsidian-cache` (run it once).
# OBSIDIAN_LIVE_VERSION picks another cached version; the default is the goldens' release.
set -euo pipefail
REPO=${OBSIDIAN_LIVE_REPO:-$(cd "$(dirname "$(readlink -f "$0")")/.." && pwd)}
VERSION=${OBSIDIAN_LIVE_VERSION:-1.15.0}
ROOT=${OBSIDIAN_LIVE_ROOT:-${XDG_CACHE_HOME:-$HOME/.cache}/remark-obsidian-live}
UNIT=remark-obsidian-live
INSTALLER=$REPO/.obsidian-cache/obsidian-installer/linux-x64/Obsidian-$VERSION
ASAR=$REPO/.obsidian-cache/obsidian-app/obsidian-$VERSION.asar
SOCKET=$ROOT/run/.obsidian-cli.sock

# Inside the unit, under `nix develop` (the installer's binaries load through nix-ld).
unit() {
  # A Wayland session in the environment makes Electron open on the user's real desktop.
  unset WAYLAND_DISPLAY NIXOS_OZONE_WL LD_LIBRARY_PATH
  local n display=""
  for n in $(seq 90 99); do
    # A killed server leaves its lock behind with no process, and the next Xvfb refuses it.
    if [ -e "/tmp/.X$n-lock" ] && ! pgrep -f "Xvfb :$n( |$)" >/dev/null; then
      rm -f "/tmp/.X$n-lock" "/tmp/.X11-unix/X$n"
    fi
    [ -e "/tmp/.X$n-lock" ] || { display=":$n"; break; }
  done
  [ -n "$display" ] || { echo "obsidian-live: displays :90-:99 are all taken" >&2; exit 1; }
  Xvfb "$display" -screen 0 1280x1024x24 +extension GLX -noreset &
  local xvfb=$!
  trap 'kill $(jobs -p) 2>/dev/null; sleep 1; kill -9 '"$xvfb"' 2>/dev/null; rm -f "/tmp/.X'"${display#:}"'-lock" "/tmp/.X11-unix/X'"${display#:}"'"' EXIT
  for _ in $(seq 1 80); do xdpyinfo -display "$display" >/dev/null 2>&1 && break; sleep 0.25; done
  echo "$display" > "$ROOT/display"
  # Chromium starves requestAnimationFrame for unmapped windows: reading view needs a WM.
  DISPLAY=$display herbstluftwm &
  sleep 1
  DISPLAY=$display XDG_RUNTIME_DIR=$ROOT/run "$INSTALLER/obsidian" \
    --no-sandbox --ozone-platform=x11 --user-data-dir="$ROOT/config"
}

cli() {
  XDG_RUNTIME_DIR=$ROOT/run "$INSTALLER/obsidian-cli" "$@"
}

start() {
  [ -x "$INSTALLER/obsidian" ] && [ -f "$ASAR" ] || {
    echo "obsidian-live: no cached Obsidian $VERSION; run parity-record once to download it" >&2
    exit 1
  }
  if systemctl --user -q is-active "$UNIT"; then
    echo "obsidian-live: already running on $(cat "$ROOT/display")"
    return
  fi
  systemctl --user reset-failed "$UNIT" 2>/dev/null || true
  rm -rf "$ROOT/config" "$ROOT/run" "$ROOT/vault" "$ROOT/display" "$ROOT/bin"
  mkdir -p "$ROOT/config" "$ROOT/run" "$ROOT/bin" && chmod 700 "$ROOT/run"
  cp -r "$REPO/test-vault" "$ROOT/vault"
  # Only this version's app: the installer loads the newest asar in its user data.
  cp "$ASAR" "$ROOT/config/"
  printf '{"vaults":{"0000000000000001":{"path":"%s","ts":1,"open":true}},"cli":true,"updateDisabled":true}\n' \
    "$ROOT/vault" > "$ROOT/config/obsidian.json"
  printf '#!/usr/bin/env bash\nXDG_RUNTIME_DIR=%q exec %q "$@"\n' \
    "$ROOT/run" "$INSTALLER/obsidian-cli" > "$ROOT/bin/obsidian"
  chmod +x "$ROOT/bin/obsidian"
  systemd-run --user --quiet --unit="$UNIT" --collect \
    --property=StandardOutput=file:"$ROOT/app.log" \
    --property=StandardError=file:"$ROOT/app.log" \
    --setenv=OBSIDIAN_LIVE_REPO="$REPO" --setenv=OBSIDIAN_LIVE_VERSION="$VERSION" \
    --setenv=OBSIDIAN_LIVE_ROOT="$ROOT" --setenv=HOME="$HOME" --setenv=PATH="$PATH" \
    nix develop "$REPO" -c bash "$REPO/scripts/obsidian-live.sh" unit
  for _ in $(seq 1 240); do
    [ -S "$SOCKET" ] && cli version >/dev/null 2>&1 && break
    systemctl --user -q is-active "$UNIT" || {
      echo "obsidian-live: the unit exited; see $ROOT/app.log" >&2
      exit 1
    }
    sleep 0.5
  done
  [ -S "$SOCKET" ] || { echo "obsidian-live: no CLI socket; see $ROOT/app.log" >&2; exit 1; }
  # A fresh user data directory opens the vault in restricted mode: the probe plugin is listed
  # but not loaded, and the file-channel instruments wait on it forever.
  cli eval 'code=app.plugins.setEnable(true).then(()=>{globalThis.__liveReady=true}); 0' >/dev/null 2>&1
  for _ in $(seq 1 40); do
    [ "$(cli eval 'code=String(globalThis.__liveReady===true && "parity-probe" in app.plugins.plugins)' 2>/dev/null)" = "=> true" ] && break
    sleep 0.25
  done
  echo "obsidian-live: Obsidian $(cli version 2>/dev/null) on $(cat "$ROOT/display"), vault $ROOT/vault"
}

case "${1:-}" in
  start) start ;;
  stop) systemctl --user stop "$UNIT" 2>/dev/null || true; echo "obsidian-live: stopped" ;;
  status)
    if systemctl --user -q is-active "$UNIT"; then
      echo "obsidian-live: running on $(cat "$ROOT/display" 2>/dev/null), vault $ROOT/vault"
    else
      echo "obsidian-live: not running"
    fi
    ;;
  cli) shift; cli "$@" ;;
  run) shift; PATH=$ROOT/bin:$PATH exec "$@" ;;
  unit) unit ;;
  *) echo "usage: obsidian-live start|stop|status|run CMD...|cli ARGS..." >&2; exit 2 ;;
esac
