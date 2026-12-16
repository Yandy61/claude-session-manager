#!/bin/bash
# Claude Session Manager 服务守护脚本：未运行则拉起（可放 crontab 定时兜底）
# 用法: bash ~/data/dev/claude-session-manager/scripts/ensure-server.sh
set -u
APP_DIR="/data2/liuyao3/dev/claude-session-manager"
LOG="/data2/liuyao3/temp/csm-server.log"
export PATH="/home/liuyao3/.local/node/bin:$PATH"

if pgrep -f "node .*claude-session-manager/server/index.js" > /dev/null 2>&1; then
    exit 0  # 已在运行
fi

cd "$APP_DIR" || exit 1
mkdir -p "$(dirname "$LOG")"
setsid nohup node server/index.js >> "$LOG" 2>&1 < /dev/null &
echo "$(date '+%F %T') 已拉起 csm-server (PID $!)" >> "$LOG"
