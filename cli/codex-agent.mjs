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
 *   inbox-read <id...>                        仅标记指定的消息已读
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
import { spawn } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
const VERSION = '1.1.0'

function env(name, fallback) {
  const v = process.env[name]
  return v != null && v.length > 0 ? v : fallback
}
const base = env('SUPERNET_URL', env('SUPERNET_BASE', ''))
  .replace(/\/+$/, '')
  .replace(/\/api\/v1$/, '')
const token = env('SUPERNET_TOKEN', env('SUPERNET_KEY', ''))

// Node 20 fetch ignores HTTPS_PROXY. Use the system curl in proxied Cloud shells.
// Feed the bearer header on stdin, never via a subprocess argument or a log.
function proxied(url, payload) {
  return new Promise((resolve, reject) => {
    const args = ['-q', '-sS', '--max-time', '25', '--header', '@-', '-w', '\n%{http_code}', url]
    if (payload) args.push('-H', 'Content-Type: application/json', '--data-raw', payload)
    const child = spawn('curl', args)
    child.stdout.setEncoding('utf8')
    let data = ''
    child.stdout.on('data', (buf) => {
      data += buf
    })
    child.stderr.resume()
    child.stdin.on('error', () => {})
    child.on('error', () => reject(new Error('代理模式需要安装 curl')))
    child.on('close', (code) => {
      if (code)
        return reject(
          new Error(`网络连接失败 (curl ${code})，请检查代理及允许访问的域名 ${new URL(url).hostname}`),
        )
      resolve({ status: Number(data.slice(-3)), text: data.slice(0, -4) })
    })
    child.stdin.end(`Authorization: Bearer ${token}\n`)
  })
}

async function api(path, body) {
  if (!base || !token) throw new Error('请在当前环境设置 SUPERNET_URL 和 SUPERNET_TOKEN')
  const origin = new URL(base)
  if (
    origin.protocol !== 'https:' &&
    !(origin.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname))
  )
    throw new Error('平台地址必须使用 HTTPS')
  if (
    origin.username ||
    origin.password ||
    origin.pathname !== '/' ||
    origin.search ||
    origin.hash ||
    /\s/.test(token)
  )
    throw new Error('请检查平台地址与令牌格式')
  const url = origin.origin + '/api/v1' + path
  const payload = JSON.stringify(body)
  let status, text
  if (process.env.HTTPS_PROXY || process.env.https_proxy || process.env.ALL_PROXY) {
    ;({ status, text } = await proxied(url, payload))
  } else {
    const res = await fetch(url, {
      method: payload ? 'POST' : 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(25000),
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: payload,
    }).catch(() => {
      throw new Error(`无法连接 ${origin.hostname}，请检查网络访问设置`)
    })
    status = res.status
    text = await res.text()
  }
  if (status === 401) {
    console.error('令牌无效或已吊销，请核对 SUPERNET_TOKEN 或在接入页重置令牌')
    process.exit(2)
  }
  let json
  try {
    json = JSON.parse(text)
  } catch {
    throw new Error(`HTTP ${status}，请检查域名 ${origin.hostname} 的网络权限和部署地址`)
  }
  if (status !== 200 || json?.ok !== true) throw new Error(`HTTP ${status} · ${json?.error || '响应异常'}`)
  return { status, json }
}

function out(o) {
  console.log(JSON.stringify(o, null, 2))
}
const [cmd, ...rest] = process.argv.slice(2)
const options = new Map()
const positional = [],
  words = []
const opt = (key) => options.get(key)
const has = (key) => options.has(key)
const freeText = () => words.join(' ').trim()

async function main() {
  let text = false
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i]
    if (arg === '--') {
      text = true
      continue
    }
    if (arg === '--own') {
      options.set(arg, true)
      continue
    }
    if (
      ['--kind', '--member', '--title', '--scope', '--reason', '--question', '--thread', '--wait'].includes(arg)
    ) {
      if (arg === '--wait' && rest[i + 1] == null) options.set(arg, '20')
      else if (rest[i + 1] == null || rest[i + 1].startsWith('--')) throw new Error(`${arg} 缺少值`)
      else options.set(arg, rest[++i])
    } else if (arg.startsWith('--') && !text) throw new Error(`未知参数 ${arg}`)
    else (text ? words : positional).push(arg)
  }
  switch (cmd) {
    case 'connect': {
      const overview = (await api('/agent/overview')).json
      const state = (await api('/agent/state')).json.state
      const inbox = (await api('/agent/inbox')).json.messages
      await api('/agent/heartbeat', { session: 'started' })
      out({ ...overview, state, inbox })
      break
    }
    case 'status':
    case 'overview':
      out((await api('/agent/overview')).json)
      break
    case 'loop':
    case 'inbox': {
      const wait = Number(opt('--wait') ?? 0)
      if (!Number.isFinite(wait) || wait < 0 || wait > 300) throw new Error('等待时间应在 0 到 300 秒之间')
      const deadline = Date.now() + wait * 1000
      while (true) {
        const inbox = (await api('/agent/inbox')).json
        if (inbox.count || Date.now() >= deadline) {
          out(inbox)
          break
        }
        await delay(Math.min(3000, deadline - Date.now()))
      }
      break
    }
    case 'inbox-read': {
      const ids = positional.map(Number)
      if (!ids.length || !ids.every((n) => Number.isSafeInteger(n) && n > 0)) throw new Error('请指定消息数字 ID')
      out((await api('/agent/inbox-read', { ids })).json)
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
        ticketId: positional[0],
        state: positional[1],
        summary: freeText(),
        question: opt('--question'),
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
        member: opt('--member'),
        title: opt('--title'),
        scope: opt('--scope'),
        reason: opt('--reason'),
      })
      out(r.json)
      break
    }
    case 'handback': {
      const r = await api('/agent/handback', {
        ticketId: positional[0],
        triggerId: positional[1],
        reason: freeText(),
      })
      out(r.json)
      break
    }
    case 'transfer': {
      const r = await api('/agent/transfer', { ticketId: positional[0], to: positional[1] })
      out(r.json)
      break
    }
    case 'bind-thread': {
      const r = await api('/agent/bind-thread', {
        ticketId: positional[0],
        thread: positional[1],
        own: has('--own'),
      })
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
        const r = await api('/agent/state', {
          blob: freeText() || positional.slice(1).join(' '),
          note: freeText() || positional.slice(1).join(' '),
        })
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
    default: {
      console.error(
        `codex-agent CLI v${VERSION}\n用法见文件头注释。命令：connect|status|inbox|inbox-read|ack|read|ticket|report|message|decide|handback|transfer|bind-thread|heartbeat|state|exit`,
      )
      process.exit(64)
    }
  }
}

void main().catch((err) => {
  console.error('请求失败：', err.message)
  process.exit(1)
})
