#!/usr/bin/env bash
# 브루 레시피 기록 저장소 설치 (토스 서버). 자동매매, 대시보드, 여행 플래너, 비서실의 서비스와 설정은 건드리지 않는다.
#   - 별도 시스템 사용자 brewstore, 127.0.0.1:8767 에만 열림, 홈 폴더 접근 차단
#   - 밖에서는 tailscale serve 의 8444 포트로, 내 Tailscale 계정만 닿는다. 인터넷(funnel)에는 열지 않는다
#   - 메모리 80MB, CPU 한 개의 20%까지만 쓰고, 서버가 바쁘거나 메모리가 모자라면 자동매매보다 먼저 양보한다
# 사용: git clone https://github.com/daily-jh/brew-recipes ~/brew-recipes && bash ~/brew-recipes/server/brew-store/install.sh
# 끄기: bash ~/brew-recipes/server/brew-store/install.sh off   (기록은 /var/lib/brew-store 에 남는다)
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OPT=/opt/brew-store VAR=/var/lib/brew-store ETC=/etc/brew-store PORT=8767 TS_PORT=8444

if [ "${1:-}" = off ]; then
  sudo tailscale serve --https=$TS_PORT off >/dev/null 2>&1 || true
  sudo systemctl disable --now brew-store.service 2>/dev/null || true
  echo "브루 저장소를 껐어요. 기록은 $VAR 에 남아 있어요."; exit 0
fi

echo "== 1/5 확인"
FREE=$(awk '/MemAvailable/{print int($2/1024)}' /proc/meminfo)
[ "$FREE" -ge 120 ] || { echo "[중단] 남은 메모리가 ${FREE}MB 뿐이에요. 자동매매에 지장이 없게 설치하지 않았어요."; exit 1; }
tailscale status >/dev/null 2>&1 || { echo "[중단] Tailscale 이 꺼져 있어요."; exit 1; }
if ss -lntH | awk '{print $4}' | grep -qE ":$PORT\$" && ! systemctl is-active --quiet brew-store; then
  echo "[중단] 포트 $PORT 를 다른 프로그램이 쓰고 있어요."; exit 1
fi
# 8444 를 다른 곳이 쓰거나 인터넷에 열려 있으면 멈춘다
sudo tailscale serve status --json 2>/dev/null | TS_PORT=$TS_PORT PORT=$PORT python3 -c '
import json, os, sys
try: d = json.load(sys.stdin)
except Exception: d = {}
port, mine = ":" + os.environ["TS_PORT"], "http://127.0.0.1:" + os.environ["PORT"]
for host, w in (d.get("Web") or {}).items():
    if host.endswith(port) and any((h.get("Proxy") or "").rstrip("/") != mine for h in (w.get("Handlers") or {}).values()): sys.exit("[중단] Tailscale 의 " + port[1:] + " 포트를 다른 곳이 쓰고 있어요.")
if any(h.endswith(port) and on for h, on in (d.get("AllowFunnel") or {}).items()): sys.exit("[중단] " + port[1:] + " 포트가 인터넷에 열려 있어요. sudo tailscale funnel --https=" + port[1:] + " off 로 먼저 닫아 주세요.")
'
(cd "$HERE" && PYTHONDONTWRITEBYTECODE=1 python3 -m unittest test_store 2>&1 | tail -1)

echo "== 2/5 전용 사용자와 폴더"
id brewstore >/dev/null 2>&1 || sudo useradd --system --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin brewstore
sudo install -d -m 755 -o root -g root "$OPT"
sudo install -m 644 -o root -g root "$HERE/store.py" "$OPT/store.py"
sudo install -d -m 700 -o brewstore -g brewstore "$VAR"
sudo install -d -m 750 -o root -g brewstore "$ETC"

echo "== 3/5 접속 계정"
LOGIN=$(tailscale status --json | python3 -c 'import json,sys; d=json.load(sys.stdin); print(d["User"][str(d["Self"]["UserID"])]["LoginName"])')
case "$LOGIN" in *@*) ;; *) echo "[중단] Tailscale 계정을 읽지 못했어요."; exit 1;; esac
printf 'BREW_ALLOWED_LOGIN=%s\nBREW_ORIGIN=https://daily-jh.github.io\n' "$LOGIN" | sudo tee "$ETC/store.env" >/dev/null
sudo chown root:brewstore "$ETC/store.env"; sudo chmod 640 "$ETC/store.env"

echo "== 4/5 서비스"
sudo tee /etc/systemd/system/brew-store.service >/dev/null <<UNIT
[Unit]
Description=brew-recipes records store (127.0.0.1:$PORT)
After=network-online.target
Wants=network-online.target

[Service]
User=brewstore
Group=brewstore
EnvironmentFile=$ETC/store.env
Environment=PYTHONDONTWRITEBYTECODE=1
ExecStart=/usr/bin/python3 $OPT/store.py --data $VAR --host 127.0.0.1 --port $PORT
Restart=on-failure
RestartSec=5
MemoryMax=80M
CPUQuota=20%
TasksMax=32
Nice=10
CPUWeight=20
OOMScoreAdjust=800
NoNewPrivileges=true
ProtectSystem=strict
ReadWritePaths=$VAR
ProtectHome=true
PrivateTmp=true
PrivateDevices=true
ProtectKernelTunables=true
ProtectKernelModules=true
ProtectKernelLogs=true
ProtectControlGroups=true
ProtectClock=true
ProtectHostname=true
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX
RestrictNamespaces=true
RestrictRealtime=true
RestrictSUIDSGID=true
LockPersonality=true
MemoryDenyWriteExecute=true
SystemCallArchitectures=native
CapabilityBoundingSet=
AmbientCapabilities=
UMask=0077

[Install]
WantedBy=multi-user.target
UNIT
sudo systemctl daemon-reload
sudo systemctl enable brew-store.service >/dev/null 2>&1
sudo systemctl restart brew-store.service

echo "== 5/5 내 Tailscale 기기에만 열기"
sudo tailscale serve --bg --https=$TS_PORT "http://127.0.0.1:$PORT" >/dev/null
sleep 2
echo
systemctl is-active brew-store.service | sed 's/^/저장소: /'
echo "계정 없는 요청 → $(curl -s -o /dev/null -w '%{http_code}' -H 'Origin: https://daily-jh.github.io' "http://127.0.0.1:$PORT/api/state" || true) (403이어야 정상)"
sudo tailscale serve status 2>/dev/null | grep -A1 ":$TS_PORT" || true
echo "끄기: bash $HERE/install.sh off"
