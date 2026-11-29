#!/bin/zsh

cd "$(dirname "$0")"
port="${ONLY_US_PORT:-5180}"

if ! command -v tailscale >/dev/null 2>&1; then
  if [ -x "/Applications/Tailscale.app/Contents/MacOS/Tailscale" ]; then
    tailscale="/Applications/Tailscale.app/Contents/MacOS/Tailscale"
  else
    printf '还没有检测到 Tailscale。请先安装并登录 Tailscale，再重新打开此文件。\n'
    open 'https://tailscale.com/download/mac'
    read -r '?按回车键关闭窗口。'
    exit 1
  fi
else
  tailscale="$(command -v tailscale)"
fi

if ! curl -fsS "http://127.0.0.1:$port/api/health" >/dev/null 2>&1; then
  printf 'Only Us 还没有运行。请先打开“启动 Only Us.command”。\n'
  read -r '?按回车键关闭窗口。'
  exit 1
fi

printf '正在把 Only Us 加入你的 Tailscale 私密网络……\n'
if ! "$tailscale" serve --bg "$port"; then
  printf '\nTailscale 尚未完成授权，或当前版本需要先在浏览器确认。\n'
  read -r '?按回车键关闭窗口。'
  exit 1
fi

printf '\n私密访问已开启。下面是女朋友设备需要访问的地址：\n\n'
"$tailscale" serve status
printf '\n只把上面的 https://...ts.net 地址发给她；不要使用 Funnel，也不要把地址公开发布。\n'
read -r '?按回车键关闭窗口。'
