#!/usr/bin/env bash
# Impact Connect - installs two proxy check tools on the server (30 Nov 2026). No secrets inside.
# Run on the server:  curl -sL https://raw.githubusercontent.com/farooqoda/oda_dashboard/server-tools/tools/install-proxy-tools.sh | bash
cat > ~/proxy-check.sh <<'ICEOF'
#!/usr/bin/env bash
# Impact Connect - proxy check v3 (29 Nov 2026). Usage:  bash proxy-check.sh [COUNTRY] [REGION] [TIMEZONE]
# Defaults: PK Punjab Asia/Karachi.  Ontario, Canada:  bash proxy-check.sh CA Ontario America/Toronto Asks for the proxy (hidden input); never prints the password.
# Usage on the server:  bash proxy-check.sh
set -u
WANT_C="${1:-PK}"; WANT_R="${2:-Punjab}"; WANT_TZ="${3:-Asia/Karachi}"
echo "Checking for: country $WANT_C, region $WANT_R, time zone $WANT_TZ"
ok=0; warn=0; bad=0
P() { printf '  ✅ %s\n' "$1"; ok=$((ok+1)); }
W() { printf '  ⚠️  %s\n' "$1"; warn=$((warn+1)); }
F() { printf '  ❌ %s\n' "$1"; bad=$((bad+1)); }
J() { python3 -c 'import sys,json
try: d=json.loads(sys.stdin.read())
except Exception: d={}
print(d.get(sys.argv[1],""))' "$1"; }
enc() { python3 -c 'import sys,urllib.parse;print(urllib.parse.quote(sys.argv[1],safe=""))' "$1"; }

echo "Paste the proxy as HOST:PORT:USERNAME:PASSWORD (you will not see it), then press Enter:"
read -rs LINE; echo
LINE=$(printf '%s' "$LINE" | tr -d '\r' | sed 's/^ *//;s/ *$//')
PHOST=${LINE%%:*}; R=${LINE#*:}; PPORT=${R%%:*}; R=${R#*:}; PUSER=${R%%:*}; PPASS=${R#*:}
if [ -z "$PHOST" ] || [ -z "$PPORT" ] || [ -z "$PUSER" ] || [ -z "$PPASS" ] || [ "$PUSER" = "$R" ]; then
  echo "❌ That does not look like HOST:PORT:USERNAME:PASSWORD. Nothing was checked."; exit 1; fi
PROXY="http://$(enc "$PUSER"):$(enc "$PPASS")@${PHOST}:${PPORT}"
UA='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'
c() { curl -s --max-time 25 -x "$PROXY" -A "$UA" "$@"; }

echo; echo "1) Does the proxy work?"
code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 25 -x "$PROXY" https://api.ipify.org)
if [ "$code" = "200" ]; then P "Proxy answers (host, port, username and password are right)"
elif [ "$code" = "407" ]; then F "Proxy refused the username or password (407)"; echo; echo "Stopped: fix the login first."; exit 1
else F "Proxy did not answer (code $code): check host and port, or the plan is not active yet"; echo; echo "Stopped."; exit 1; fi

echo; echo "2) Is it a different IP from the server?"
SIP=$(curl -s --max-time 15 https://api.ipify.org); IP=$(c https://api.ipify.org)
if [ -n "$IP" ] && [ "$IP" != "$SIP" ]; then P "LinkedIn will see $IP (the server itself is $SIP)"; else F "Same IP as the server ($SIP): traffic is not going through the proxy"; fi

echo; echo "3) Is it static (same IP every time)?"
same=0; for i in 1 2 3 4 5; do n=$(c https://api.ipify.org); [ "$n" = "$IP" ] && same=$((same+1)); sleep 2; done
if [ "$same" = "5" ]; then P "Same IP 5 times out of 5"; else F "IP changed ($same of 5 the same): this is a rotating proxy, not static"; fi

echo; echo "4) Where is it?"
INFO=$(c https://ipinfo.io/json)
country=$(printf '%s' "$INFO" | J country); region=$(printf '%s' "$INFO" | J region); city=$(printf '%s' "$INFO" | J city)
org=$(printf '%s' "$INFO" | J org); tz=$(printf '%s' "$INFO" | J timezone)
echo "     $city, $region, $country | $org | $tz"
[ "$country" = "$WANT_C" ] && P "Country $WANT_C" || F "Country is '$country', not $WANT_C"
case "$region" in *"$WANT_R"*) P "Region $WANT_R";; "") W "Region not shown";; *) F "Region is $region, not $WANT_R";; esac
[ "$tz" = "$WANT_TZ" ] && P "Time zone $WANT_TZ" || W "Time zone is '$tz' (expected $WANT_TZ)"

echo; echo "5) Home internet, or data centre / VPN?"
API=$(c 'http://ip-api.com/json/?fields=status,isp,org,as,proxy,hosting,mobile')
isp=$(printf '%s' "$API" | J isp); hosting=$(printf '%s' "$API" | J hosting); px=$(printf '%s' "$API" | J proxy); mob=$(printf '%s' "$API" | J mobile)
echo "     ISP: $isp | data centre: $hosting | known proxy/VPN: $px | mobile: $mob"
[ "$hosting" = "False" ] && P "Not a data centre IP" || { [ "$hosting" = "True" ] && F "Listed as a data centre IP" || W "Could not read the data centre flag"; }
[ "$px" = "False" ] && P "Not on known proxy/VPN lists" || { [ "$px" = "True" ] && W "On a known proxy/VPN list (ip-api)" || W "Could not read the proxy flag"; }

echo; echo "6) Scamalytics fraud score (lower is better)"
score=$(c "https://scamalytics.com/ip/$IP" | grep -o 'Fraud Score: [0-9]*' | head -1 | grep -o '[0-9]*$')
if [ -z "$score" ]; then W "Could not read it here: open https://scamalytics.com/ip/$IP in your browser"
elif [ "$score" -lt 20 ]; then P "Score $score (low risk)"
elif [ "$score" -lt 60 ]; then W "Score $score (medium): ask the provider for a cleaner IP"
else F "Score $score (high): ask the provider to replace this IP"; fi

echo; echo "7) LinkedIn (information only, not counted)"
echo "     LinkedIn refuses scripts like this one on every IP (also on a normal home connection: 403, checked 28 Nov 2026)."
echo "     The real LinkedIn test is done later in the server browser."

echo; echo "RESULT: $ok passed, $warn to look at, $bad failed"
[ "$bad" = "0" ] && echo "Send this report to Claude (it contains no password)." || echo "Send this report to Claude; do not continue setup yet."
ICEOF
cat > ~/port-check.sh <<'ICEOF'
#!/usr/bin/env bash
# Impact Connect - quick proxy connection check (30 Nov 2026). No password needed.
# Usage on the server:  bash ~/port-check.sh
read -rp "HOST (IP or name): " H; read -rp "PORT: " P
H=$(printf '%s' "$H" | tr -d '\r ' ); P=$(printf '%s' "$P" | tr -d '\r ')
echo "host = $H   port = $P"
if [[ "$H" =~ ^[0-9.]+$ ]]; then echo "DNS: not needed (host is an IP)"
else getent hosts "$H" >/dev/null && echo "DNS: OK" || echo "DNS: host name not found"; fi
timeout 10 bash -c "</dev/tcp/$H/$P" 2>/dev/null && echo "PORT: open (the server can reach the proxy)" \
  || echo "PORT: closed / not reachable (wrong host or port, plan not active, or the server IP must be whitelisted)"
echo "This server's IP (for whitelisting): $(curl -s --max-time 10 https://api.ipify.org)"
ICEOF
chmod +x ~/proxy-check.sh ~/port-check.sh && ls -la ~/proxy-check.sh ~/port-check.sh
