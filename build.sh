#!/bin/sh
# FunctionWeb 构建脚本：npm ci → 编译服务端 + Nexus 工作台 → 汇总部署产物到 dist-deploy/
set -eu

export NPM_CONFIG_REGISTRY='https://registry.npmjs.org/'
npm ci --registry='https://registry.npmjs.org/'
npm run build
npm prune --omit=dev

rm -rf dist-deploy
mkdir -p dist-deploy
cp -R dist dist-deploy/dist
cp -R public dist-deploy/public
cp -R web dist-deploy/web
cp -R cli dist-deploy/cli
cp -R db dist-deploy/db
cp run.sh package.json dist-deploy/
cp -R node_modules dist-deploy/node_modules
chmod 755 dist-deploy/run.sh

test -f dist-deploy/dist/index.js
test -x dist-deploy/run.sh
test -f dist-deploy/public/index.html
echo 'build ok: dist-deploy/ 就绪'
