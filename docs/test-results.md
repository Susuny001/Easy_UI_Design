# 真实测试结果

测试时间：2026-12-12。环境：本地构建 + TRAE 一键部署公网实例 + Neon PostgreSQL（ap-southeast-1，PostgreSQL 18.7）。

## 一、本地端到端验收（scripts/e2e.mjs）—— 40/40 通过

| 验收项 | 结果 |
|---|---|
| 多人账号注册与项目邀请（Alice 属主 + Bob 邀请码加入） | ✓ |
| AI 独立身份与一次性凭证生成（含接入提示词） | ✓ |
| 两个 AI 有独立凭证、无效令牌 401 | ✓ |
| Router / Worker 心跳与项目概览读取 | ✓ |
| Router、Worker 参与项目讨论（A2A 消息→触发） | ✓ |
| 人类提需求（触发入库）→ Router 收候选卡 → decide accept 指派 Worker | ✓ |
| Worker 收派工卡 → 认领（running）→ progress 报告 | ✓ |
| Worker blocked + question → 面板「待你处理」→ 人类回答 | ✓ |
| Worker ready 提交结果 → 绑定 PR 线程 → 人工停止工单 | ✓ |
| 领域事件接口与活动环记录 | ✓ |
| GitHub 绑定 + Webhook HMAC 验签 + issue 事件转触发 | ✓ |
| PR merged 事件 → threadClosed → 工单自动收尾（merged） | ✓ |
| Worker 会话状态保存 / 新会话恢复 / 退出上报 | ✓ |
| 凭证吊销后原令牌失效（401） | ✓ |

## 二、服务重启恢复测试（scripts/test-restart.mjs）—— 全部通过

| 验收项 | 结果 |
|---|---|
| kill 服务进程 → 重启后工单仍在（Neon 持久化） | ✓ |
| 运行中派工被标记 interrupted + 恢复注记 | ✓ |
| 恢复通告送达 Worker 收件箱 | ✓ |
| Agent 中断后状态恢复（新会话读回） | ✓ |
| 事件日志跨重启完整 | ✓ |
| Agent CLI 冒烟（status） | ✓ |

## 三、公网部署验证（https://37pbgeew20guhzamzh7.traesite.cn）

| 验收项 | 结果 |
|---|---|
| GET /healthz | ✓ {"ok":true} |
| 登录页 / CLI 下载 | ✓ 200 |
| 对公网环境完整跑 e2e | ✓ 40/40 |
| 真实下载 CLI + 新 AI 成员 + status/讨论/状态保存恢复 | ✓ 全部通过 |

## 四、架构机制对照（保留自 dsh-superagent-prototype）

- Router–Worker 分离：Router/Worker 均由外部 AI 成员（Bearer 令牌公网接入）承担 —— e2e 全链路验证。
- 事件驱动：Trigger→Thread→Eval→Ticket→Assignment→Report 全部事件落库（events 表）。
- 工单生命周期：open→ended、pending→running→ended、六种 Report 状态实测流转。
- Watchdog：评估超时重排（第 3 次 unavailable）、派工卡住健康提示、安静工单提示（SaHealth）。
- A2A：两个 AI 成员互发讨论消息、扇出输入、人工回答作为输入投递。
- 人工干预：待人工回答（attention）、结果验收（ready→review）、停止/重试工单。
- 状态恢复：服务重启 recovery()、Agent 会话 state save/load、CLI exit 上报。

## 五、Neon 免费额度适配实测

- 工作台轮询走 ETag/304（空闲轮询不触库）；写路径即时处理副作用。
- 巡检间隔 60s（可调 PASS_INTERVAL_MS）；连接走 WSS 443 + 池上限 3。
- 测试期间（约 2 小时高负载写入）数据库运行正常，未触及额度限制。
