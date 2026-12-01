#!/usr/bin/env bash
# Impact Connect - server mode: prepare ONE LinkedIn account's browser folder (30 Nov 2026; WebRTC policy 1 Dec 2026). No secrets inside this file.
# Usage on the server:
#   curl -sL https://raw.githubusercontent.com/farooqoda/oda_dashboard/server-tools/tools/install-account.sh | bash -s NAME PORT TIMEZONE
#   e.g.  ... | bash -s bashir 3002 America/Toronto
set -euo pipefail
NAME="${1:-}"; PORT="${2:-3002}"; TZV="${3:-America/Toronto}"
if [ -z "$NAME" ] || [[ "$NAME" =~ [^a-z0-9_-] ]]; then echo "Give a short name (a-z, 0-9, _ or -), e.g. bashir"; exit 1; fi
if ! [[ "$PORT" =~ ^[0-9]{4,5}$ ]]; then echo "PORT must be a number like 3002"; exit 1; fi
DIR="$HOME/ic-server-mode/$NAME"
if [ -f "$DIR/.env" ]; then echo "$DIR/.env already exists - nothing changed."; exit 1; fi
mkdir -p "$DIR/config/impact-connect-ext" "$DIR/policies"; cd "$DIR"
# WebRTC must never use the server's own IP (the command-line flag alone was not enough; a managed policy is)
echo '{"WebRtcIPHandling":"disable_non_proxied_udp"}' > policies/webrtc.json

echo "Paste the proxy as HOST:PORT:USERNAME:PASSWORD (you will not see it), then press Enter:"
read -rs LINE < /dev/tty; echo
LINE=$(printf '%s' "$LINE" | tr -d '\r' | sed 's/^ *//;s/ *$//')
PH=${LINE%%:*}; R=${LINE#*:}; PP=${R%%:*}; R=${R#*:}; PU=${R%%:*}; PW=${R#*:}
if [ -z "$PH" ] || [ -z "$PP" ] || [ -z "$PU" ] || [ -z "$PW" ] || [ "$PU" = "$R" ]; then echo "That does not look like HOST:PORT:USERNAME:PASSWORD. Nothing was made."; exit 1; fi
enc() { python3 -c 'import sys,urllib.parse;print(urllib.parse.quote(sys.argv[1],safe=""))' "$1"; }
UPSTREAM="http://$(enc "$PU"):$(enc "$PW")@${PH}:${PP}"
BPASS=$(python3 -c 'import secrets,string;a=string.ascii_letters+string.digits;print("".join(secrets.choice(a) for _ in range(20)))')

cat > docker-compose.yml <<'ICEOF'
# Impact Connect - server mode, ONE folder = ONE LinkedIn account. Settings come from .env in this folder.
# Chromium traffic goes through gost to this account's own static proxy. The web view listens on 127.0.0.1 only:
# open it through an SSH tunnel and never open its port in the Oracle firewall.
services:
  ic-proxy:
    image: gogost/gost:latest
    container_name: ic-proxy-${IC_NAME}
    command: ["-L", "http://:8080", "-F", "${IC_UPSTREAM_PROXY}"]
    restart: unless-stopped
  ic-browser:
    image: lscr.io/linuxserver/chromium:latest
    container_name: ic-browser-${IC_NAME}
    depends_on: [ic-proxy]
    security_opt:
      - seccomp:unconfined
    environment:
      - PUID=${IC_UID:-1000}
      - PGID=${IC_GID:-1000}
      - TZ=${IC_TZ}
      - LC_ALL=en_US.UTF-8
      - CUSTOM_USER=${IC_BROWSER_USER}
      - PASSWORD=${IC_BROWSER_PASSWORD}
      - CHROME_CLI=--proxy-server=http://ic-proxy:8080 --force-webrtc-ip-handling-policy=disable_non_proxied_udp --lang=en-US ${IC_EXT_FLAG:-}
    volumes:
      - ./config:/config
      - ./policies:/etc/chromium/policies/managed:ro
    ports:
      - "127.0.0.1:${IC_PORT}:3001"
    shm_size: "1gb"
    restart: unless-stopped
ICEOF

umask 077
cat > .env <<ENVEOF
# Account $NAME - never share this file (proxy password and browser password)
IC_NAME=$NAME
IC_PORT=$PORT
IC_TZ=$TZV
IC_UPSTREAM_PROXY=$UPSTREAM
IC_BROWSER_USER=$NAME
IC_BROWSER_PASSWORD=$BPASS
IC_UID=$(id -u)
IC_GID=$(id -g)
# Extension: leave empty for the pre-live tests. After copying the extension into config/impact-connect-ext, set:
# IC_EXT_FLAG=--load-extension=/config/impact-connect-ext
IC_EXT_FLAG=
ENVEOF
chmod 600 .env

echo
echo "Ready: $DIR"
echo "  Browser web view : https://localhost:$PORT  (through the SSH tunnel)"
echo "  Web view login   : user $NAME  /  password $BPASS"
echo "  (write the password down now; it is also in $DIR/.env)"
echo "Next: cd $DIR && docker compose up -d"
