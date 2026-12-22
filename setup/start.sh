#!/bin/sh
# 학생부 작업실 켜기(맥)
app=$(cd "$(dirname "$0")" && pwd -P)
node="$app/../node/bin/node"
[ -x "$node" ] || node=node
export NODE_USE_SYSTEM_CA=1
exec "$node" "$app/server.mjs" "$@"
