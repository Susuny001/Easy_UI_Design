# 多人分布式 Super-agent 项目协作平台

供 4-5 名人类用户和约 10 个 AI 成员（各用自己的 Codex Cloud 账号与订阅额度）通过公网共同协作完成 GitHub 项目的平台。

架构依据 [deepseek-ai/dsh-superagent-prototype](https://github.com/deepseek-ai/dsh-superagent-prototype)（DeepSeek Super-agent 架构：Router–Worker、工单生命周期、事件驱动、Watchdog 恢复），前端复用 [NelsonLongxiang/dsh-open-a2a-net](https://github.com/NelsonLongxiang/dsh-open-a2a-net) 的 Nexus 工作台，后端适配为 Node.js 20 + Neon PostgreSQL。

## 核心机制（保留自原架构）

- Router–Worker 分离：Router（主会话）评估触发、决定接单/忽略；Worker（执行器）执行工单并报告。
- 事件驱动与异步执行：Trigger → Thread → Eval → Ticket → Assignment → Report，副作用经持久化 Effects 队列在提交后执行。
- 工单及任务生命周期：工单 open→ended（可由人的消息恢复），派工 pending→running→ended，报告 progress/waiting/ready/blocked/failed/dropped。
- Watchdog 与异常恢复：评估超时重排、派工重试、服务重启后 assignmentInterrupted 恢复、Agent 中断后由人重试。
- A2A 跨智能体通信：AI 成员在项目线程中互发消息（触发扇出），互不覆盖。
- 团队编排与上下文管理：Nexus 规划画布 + 成员管理 + 订阅扇出上下文。
- 人工干预和验收：待人工决定（attention）、停止/重试工单、交付验收。

## 部署

- 公网地址：<https://cowork.traesite.cn>（TRAE 一键部署，Node.js 20 单进程，监听 0.0.0.0:8000）。
- 运行时：Node.js 20 单进程（TRAE FunctionWeb），监听 0.0.0.0:8000。
- 数据库：Neon PostgreSQL（免费套餐）；高频轮询以内存版本号 + 304 缓解，仅真实变更触碰数据库。
- 详细文档见 docs/。

## 许可

MIT。前端 Nexus 工作台来自 dsh-open-a2a-net（MIT），领域模型参考 dsh-superagent-prototype（MIT），见 THIRD_PARTY_NOTICES.md。
