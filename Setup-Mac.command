#!/bin/bash
cd "$(dirname "$0")" || exit 1
bash scripts/setup-macos.sh
status=$?
if [ "$status" -ne 0 ]; then
  echo
  echo "部署失败，按回车关闭…"
  read -r _
fi
