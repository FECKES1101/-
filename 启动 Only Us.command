#!/bin/zsh

cd "$(dirname "$0")"

if ! command -v npm >/dev/null 2>&1; then
  printf '未检测到 Node.js / npm。请先安装 Node.js，然后重新打开此文件。\n'
  read -r '?按回车键关闭窗口。'
  exit 1
fi

if [ ! -d node_modules ]; then
  printf '首次运行，正在准备 Only Us…\n'
  npm install || {
    printf '\n准备失败，请检查网络后重试。\n'
    read -r '?按回车键关闭窗口。'
    exit 1
  }
fi

printf '检查 Only Us 访问口令设置……\n'
npm run set-password || {
  printf '\n口令设置未完成，Only Us 暂未启动。\n'
  read -r '?按回车键关闭窗口。'
  exit 1
}

port="${ONLY_US_PORT:-5180}"

if command -v lsof >/dev/null 2>&1 && lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1; then
  if curl -fsS "http://127.0.0.1:$port/api/health" >/dev/null 2>&1; then
    printf 'Only Us 已经在运行，正在打开浏览器。\n'
    open "http://127.0.0.1:$port/"
    exit 0
  fi
  printf '端口 %s 已被其他程序占用，Only Us 无法启动。\n' "$port"
  printf '请关闭占用该端口的程序后，再重新打开这个文件。\n'
  read -r '?按回车键关闭窗口。'
  exit 1
fi

printf '正在构建并打开 Only Us。保持此窗口打开即可继续使用。\n'
npm run build || exit 1
PORT="$port" node server.mjs > .only-us-server.log 2>&1 &
server_pid=$!
trap 'kill "$server_pid" 2>/dev/null' EXIT INT TERM
ready=0
for attempt in {1..30}; do
  if curl -fsS "http://127.0.0.1:$port/api/health" >/dev/null 2>&1; then
    ready=1
    break
  fi
  sleep 0.2
done
if [ "$ready" -ne 1 ]; then
  printf 'Only Us 启动失败，请查看 .only-us-server.log。\n'
  exit 1
fi
open "http://127.0.0.1:$port/"
wait "$server_pid"
