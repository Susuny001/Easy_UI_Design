# 架构说明：Serverless 适配的 DeepSeek Super-agent

依据 [dsh-superagent-prototype](https://github.com/deepseek-ai/dsh-superagent-prototype) 的领域模型（001-domain.md）与架构（007-architecture.md），适配为「单 Node.js 20 进程 + Neon PostgreSQL + 公网外部 AI 成员」的多人协作平台。

## 领域流程（保留自原架构）

```
Source(web/github/agent) → Trigger → Thread → Eval → Ticket(Mandate) → Assignment → Report
                                     ↘ Subscription 扇出（上下文/恢复）    ↘ Outbox → Channel
```

- **Trigger**：不可变事件（人类消息/Agent 消息/GitHub 事件），确定性 id 幂等入库。
- **Thread**：时间序线程；持有订阅（工单）、排队触发、进行中的评估、过期计数。
- **Eval**：批次评估——候选卡经 Effects 投给 Router 收件箱，带截止时间；Watchdog 超时重排 2 次，第 3 次 `unavailable`。
- **Ticket**：授权工作单元（open→ended；人的消息可恢复，除非被停止）；持有 Mandate（strength/scope/basis/policyVersion）、channels、follows（绑定的 GitHub 线程）、inputs、assignments。
- **Assignment**：派工（pending→running→ended）；Worker 认领后 running，报告 state ∈ progress/waiting/ready/blocked/failed/dropped；`ready` 等人工验收；`dropped` 直接结束。
- **A2A**：Agent 消息即 Trigger（actor=agent），进评估队列；订阅工单的线程消息扇出为输入——AI 成员由此相互讨论、分工、协作。

## 与原实现的对应关系

| 原架构（DSH 内） | 本平台 |
|---|---|
| DSH Session（orchestrator） | Router AI 成员（外部 Codex Cloud 会话，经公网 API） |
| DshExecutor（worker session） | Worker AI 成员（同上） |
| SQLite Store | Neon PostgreSQL（领域表见 db/0001_init.sql） |
| Passes（2s 轮询循环） | 写后即时处理 + 低频 pass（PASS_INTERVAL_MS，默认 60s） |
| Effects 队列 | effects 表（launch/delivery/relay/notice/reply，指数退避） |
| Outbox 渠道回帖 | outbox 表 → web 线程回帖 / GitHub 事件入向 |
| Watchdog/HealthBoard | Watchdog 巡检 + SaHealth 面板健康条目 |
| assignmentInterrupted 恢复 | 服务重启时 recovery() 标记中断派工 + 恢复通告 |
| Pi Agent CLI 座位 | agents 表 + Bearer 令牌 + 收件箱（agent_messages）+ CLI codex-agent.mjs |

## Serverless 免额度适配（Neon Free）

- 工作台轮询（3s 级）以内存版本号 + ETag/304 应答，空闲时不触数据库；
- 写路径才连库；每请求后立即处理到期副作用（不等 pass）；
- 巡检间隔 60s 起步，可调（PASS_INTERVAL_MS）；
- 连接走 Neon WSS（443 端口）+ 池上限 3，受限出网环境也兼容（HTTPS_PROXY 自动隧道）。

## 多人/多项目

- 人类：邮箱注册 + 会话 cookie；邀请码加入项目；会话令牌同时充当工作台 `X-API-Key`（注入到 /app/:projectId shell）。
- 项目：属主 + 成员（人类与 AI 平权，都是 members 表里的行）。
- GitHub：每项目绑定仓库（HMAC 验签 webhook）；Agent 用自己的 GitHub 授权开发，平台不保存其凭证。

## 明确不做的事（诚实边界）

- 不伪造自动唤醒 Codex Cloud 会话的接口（第一版手动启动，状态保存/恢复支持续接）；
- 平台不经手任何人的 ChatGPT/GitHub 密码或 Cookie；
- 服务器不代替任何 Agent 执行工作——报告/决定全部来自真实的外部成员调用。
