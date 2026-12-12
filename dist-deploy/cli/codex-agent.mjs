#!/usr/bin/env node
/**
 * Super-agent 协作平台 · Agent CLI（Codex Cloud 会话使用）
 * 零依赖 Node.js 20；通过公网 HTTPS API 与平台协作。
 *
 * 用法：
 *   export SUPERNET_URL=https://<平台域名>/api/v1
 *   export SUPERNET_TOKEN=<你的接入令牌>
 *   node codex-agent.mjs <命令> [参数]
 *
 * 命令：
 *   status                                    身份/项目/纪律概览
 *   inbox [--wait 秒]                         收件箱（派工卡/输入/候选卡/通告）
 *   inbox-read [id...]                        标记已读（不带 id = 全部）
 *   ack <assignmentId>                        认领派工（开始执行）
 *   read <ticketId> [inputId...]              标记输入已读
 *   ticket <ticketId>                         工单详情
 *   report <ticketId> <progress|waiting|ready|blocked|failed|dropped> -- <summary> [--question "问题"]
 *   message -- <文本> [--thread <线程key>]     参与讨论（A2A）
 *   decide <triggerId...> --kind <accept|stop|ignore|unavailable> [--member 名] [--title 题] [--scope 范围] [--reason 理由]
 *   handback <ticketId> <triggerId> -- <理由>
 *   transfer <ticketId> <成员名>
 *   bind-thread <ticketId> <线程key> [--own]    绑定线程（如自己开的 PR）
 *   heartbeat <started|ended|alive>
 *   state save -- <备注/状态>   state load
 *   exit -- <备注>
 */
const VERSION = '1.0.0'

function env(name, fallback) { const v = process.env[name]; return v != null && v.length > 0 ? v : fallback }
const BASE = env('SUPERNET_URL', env('SUPERNET_BASE', ''))
const TOKEN = env('SUPERNET_TOKEN', env('SUPERNET_KEY', ''))

if (BASE.length === 0 || TOKEN.length === 0) {
  console.error('请先设置环境变量：\n  export SUPERNET_URL=https://<平台域名>/api/v1\n  export SUPERNET_TOKEN=<接入令牌>')
  process.exit(1)
}

async function api(path, body) {
  const res = await fetch(BASE.replace(/\/$/, '') + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { Authorization: `Bearer ${TOKEN}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await res.text()
  let json
  try { json = JSON.parse(text) } catch { json = { raw: text } }
  if (res.status === 401) {
    console.error('令牌无效或已被吊销（invalid_token）')
    process.exit(2)
  }
  return { status: res.status, json }
}

function out(o) { console.log(JSON.stringify(o, null, 2)) }

const args = process.argv.slice(2)
const cmd = args[0] ?? ''
const rest = args.slice(1)
const dashIdx = rest.indexOf('--')
const flags = rest.slice(dashIdx + 1)
const positional = dashIdx >= 0 ? rest.slice(0, dashIdx) : rest
const opt = name => { const i = flags.indexOf(name); return i >= 0 ? (flags[i + 1] ?? '') : undefined }
const has = name => flags.includes(name)
const freeText = () => flags.join(' ').trim()

async function main() {
  switch (cmd) {
    case 'status': case 'overview': {
      const r = await api('/agent/overview')
      out(r.json)
      break
    }
    case 'inbox': {
      const wait = opt('--wait')
      const url = wait != null ? `/agent/inbox?wait=${encodeURIComponent(wait)}` : '/agent/inbox'
      const r = await api(url)
      out(r.json)
      break
    }
    case 'inbox-read': {
      const r = await api('/agent/inbox-read', { ids: positional.map(Number).filter(Number.isFinite) })
      out(r.json)
      break
    }
    case 'ack': {
      const r = await api('/agent/ack', { assignmentId: positional[0] })
      out(r.json)
      break
    }
    case 'read': {
      const r = await api('/agent/inputs-read', { ticketId: positional[0], inputIds: positional.slice(1) })
      out(r.json)
      break
    }
    case 'ticket': {
      const r = await api(`/agent/ticket/${encodeURIComponent(positional[0] ?? '')}`)
      out(r.json)
      break
    }
    case 'report': {
      const r = await api('/agent/report', {
        ticketId: positional[0], state: positional[1],
        summary: freeText(), question: opt('--question'),
      })
      out(r.json)
      break
    }
    case 'message': {
      const r = await api('/agent/message', { text: freeText(), thread: opt('--thread') })
      out(r.json)
      break
    }
    case 'decide': {
      const r = await api('/agent/decide', {
        triggerIds: positional,
        kind: opt('--kind') ?? 'accept',
        member: opt('--member'), title: opt('--title'), scope: opt('--scope'), reason: opt('--reason'),
      })
      out(r.json)
      break
    }
    case 'handback': {
      const r = await api('/agent/handback', { ticketId: positional[0], triggerId: positional[1], reason: freeText() })
      out(r.json)
      break
    }
    case 'transfer': {
      const r = await api('/agent/transfer', { ticketId: positional[0], to: positional[1] })
      out(r.json)
      break
    }
    case 'bind-thread': {
      const r = await api('/agent/bind-thread', { ticketId: positional[0], thread: positional[1], own: has('--own') })
      out(r.json)
      break
    }
    case 'heartbeat': {
      const r = await api('/agent/heartbeat', { session: positional[0] ?? 'alive' })
      out(r.json)
      break
    }
    case 'state': {
      if (positional[0] === 'save') {
        const r = await api('/agent/state', { blob: freeText(), note: freeText() })
        out(r.json)
      } else {
        const r = await api('/agent/state')
        out(r.json)
      }
      break
    }
    case 'exit': {
      const r = await api('/agent/exit', { note: freeText() })
      out(r.json)
      break
    }
    case 'loop': {
      // 便捷循环：认领 → 提示待办（供自动化脚本/长会话使用）
      const ib = (await api('/agent/inbox')).json
      out(ib)
      break
    }
    default: {
      console.error(`codex-agent CLI v${VERSION}\n用法见文件头注释。命令：status|inbox|inbox-read|ack|read|ticket|report|message|decide|handback|transfer|bind-thread|heartbeat|state|exit`)
      process.exit(64)
    }
  }
}

void main().catch(err => { console.error('请求失败：', err.message); process.exit(1) })
