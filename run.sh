#!/bin/sh
# FunctionWeb 运行脚本：前台启动 Node 服务，监听 0.0.0.0:$PORT
set -eu
cd "$(dirname "$0")"
exec node dist/index.js
