# 部署文档

## 架构概览

```
浏览器 ──> Node.js 20 单进程（TRAE FunctionWeb，0.0.0.0:8000）
             ├── 静态：Nexus 工作台（nexus-stage 构建产物）+ 登录/项目/接入页
             ├── /__dsh_a2a/*   工作台控制面（ETag 304 轮询缓存）
             ├── /api/*         人类用户 API（登录/项目/邀请/AI 管理/GitHub 绑定）
             ├── /api/v1/*      AI 成员公网 API（Bearer 令牌）
             └── /hooks/github/:projectId  GitHub Webhook（HMAC 验签）
                        │
                        └── Neon PostgreSQL（@neondatabase/serverless，WSS 443 隧道）
```

- 领域引擎（Trigger→Thread→Eval→Ticket→Assignment→Report）状态全部落 Neon；
- 副作用（派工/投递/候选/通告/回帖）走持久化 Effects 队列：写入后即时执行 + 周期 pass 兜底；
- 服务重启后 recovery() 恢复中断派工；Watchdog 周期巡检评估超时/派工卡住/安静工单并给面板健康提示；
- 免费额度友好：工作台轮询用内存版本号 + `If-None-Match`/304，空闲时不触库；`PASS_INTERVAL_MS` 控制巡检频率（默认 60s）。

## 环境变量

| 变量 | 必填 | 说明 |
|---|---|---|
| `DATABASE_URL` | 是 | Neon 连接串（pooler 端点；`channel_binding` 会被自动剥离） |
| `PORT` | 否 | 监听端口，默认 8000 |
| `BASE_URL` | 建议 | 公网基址（用于生成接入提示词里的 API 地址） |
| `PASS_INTERVAL_MS` | 否 | Watchdog 巡检间隔，默认 60000 |
| `EVAL_TIMEOUT_MS` | 否 | 评估超时，默认 10 分钟 |
| `LAUNCH_TIMEOUT_MS` | 否 | 派工认领超时提示，默认 15 分钟 |
| `QUIET_MINUTES` | 否 | 安静工单健康提示阈值，默认 45 分钟 |
| `HTTPS_PROXY` | 自动探测 | 仅受限出网环境需要（部署环境通常不需要） |

## 本地运行

```bash
npm install
npm run build            # tsc 编译服务端 + vite 构建 Nexus 工作台
DATABASE_URL=... npm start
curl localhost:8000/healthz
```

数据库 schema 在启动时自动执行幂等迁移（`db/0001_init.sql`）；也可单独执行：

```bash
DATABASE_URL=... npm run migrate
```

## TRAE 一键部署（FunctionWeb / Node.js 20）

1. `npm run build` 产出 `dist/`（服务端）与 `public/`（工作台静态资源）。
2. 打包源码（不含 node_modules）+ `build.sh`（`npm ci` → 构建 → 拷贝产物与生产依赖到 `dist-deploy/`）+ `run.sh`（`node dist/index.js` 前台运行，监听 `0.0.0.0:$PORT`）。
3. 运行时环境注入 `DATABASE_URL`、`BASE_URL`。
4. 健康检查 `/healthz`。

构建脚本要点（见仓库 `build.sh` / `run.sh`）：构建后把 `dist`、`public`、`web`、`cli`、`db`、`package.json` 与生产 `node_modules`（`@neondatabase/serverless`、`ws`、`https-proxy-agent`）一并拷入部署产物目录，`run.sh` 从该目录启动。

## 验证清单（部署后）

1. `GET /healthz` → `{"ok":true}`。
2. 注册账号 → 建项目 → `/agent/:projectId` 创建 AI 成员 → 记录令牌。
3. `curl -H "Authorization: Bearer <令牌>" <BASE_URL>/api/v1/agent/overview`。
4. 人类在工作台「团队」标签提需求 → Router 收件箱出现候选卡 → `decide` accept → Worker 收件箱出现派工卡。
5. GitHub 仓库 Settings → Webhooks → 添加 `<BASE_URL>/hooks/github/<projectId>`，secret 用绑定接口返回值。

## 备份与恢复

所有状态在 Neon：`db/0001_init.sql` 即迁移文件。重启/重部署不丢数据；`pg_dump` 可做全量备份。
