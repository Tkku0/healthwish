#!/bin/sh
# AntiGravity bridge start/stop helper (this phone / Termux-like shell)
# Usage: sh start.sh [start|stop|status]
set -u
DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
PORT="${AGY_BRIDGE_PORT:-8787}"
URL="http://127.0.0.1:${PORT}"
LOG="$DIR/bridge.log"
PID="$DIR/bridge.pid"

if command -v node >/dev/null 2>&1; then
  NODE_BIN="node"
elif [ -x /data/user/0/ai.antigem/files/usr/bin/node ]; then
  NODE_BIN="/data/user/0/ai.antigem/files/usr/bin/node"
else
  echo "node nahi mila — Termux/Antigem terminal me node install karo"
  exit 1
fi

check() {
  if command -v curl >/dev/null 2>&1; then
    curl -s -m 2 "$URL/health" >/dev/null 2>&1
  else
    "$NODE_BIN" -e "fetch('$URL/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" >/dev/null 2>&1
  fi
}

if [ "${1:-start}" = "stop" ]; then
  if [ -f "$PID" ] && kill -0 "$(cat "$PID")" 2>/dev/null; then
    kill "$(cat "$PID")" 2>/dev/null && echo "AntiGravity bridge stopped"
    rm -f "$PID"
  else
    pkill -f "antigravity-bridge/server.mjs" 2>/dev/null && echo "AntiGravity bridge stopped" || echo "Bridge chal nahi raha tha"
  fi
  exit 0
fi

if [ "${1:-start}" = "status" ]; then
  if check; then
    echo "AntiGravity bridge ONLINE → $URL/v1"
    if command -v curl >/dev/null 2>&1; then curl -s -m 2 "$URL/health"; echo; fi
  else
    echo "AntiGravity bridge OFFLINE (start: sh $0)"
    exit 1
  fi
  exit 0
fi

if check; then
  echo "AntiGravity bridge pehle se ONLINE hai → $URL/v1"
  exit 0
fi

AGY_BRIDGE_PORT="$PORT" nohup "$NODE_BIN" "$DIR/server.mjs" >>"$LOG" 2>&1 &
echo $! >"$PID"
i=0
while [ "$i" -lt 10 ]; do
  sleep 1
  if check; then
    echo "AntiGravity bridge started ✓ → $URL/v1"
    echo "HealthWish → Settings → AI Assistant → AntiGravity Bridge → Use AntiGravity Bridge"
    exit 0
  fi
  i=$((i + 1))
done
echo "Start hua par health check fail — log dekho: $LOG"
tail -n 8 "$LOG" 2>/dev/null
exit 1
