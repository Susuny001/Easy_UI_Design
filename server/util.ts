/** 工具：确定性 id、令牌、哈希、时间。 */
import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto'

export { randomUUID }

export function hashId(...parts: string[]): string {
  return createHash('sha256').update(parts.join('\u0000')).digest('hex')
}

export function ticketId(seed: string): string {
  return 'T-' + hashId('ticket', seed, Date.now().toString(), randomBytes(4).toString('hex')).slice(0, 12)
}

export function newToken(): string {
  return 'sat_' + randomBytes(24).toString('base64url')
}

export function newSessionToken(): string {
  return 'web_' + randomBytes(24).toString('base64url')
}

export function hashToken(token: string): string {
  return scryptSync(token, 'superteam-agent-token', 32).toString('hex')
}

export function verifyToken(token: string, hash: string): boolean {
  const a = Buffer.from(hashToken(token), 'hex')
  const b = Buffer.from(hash, 'hex')
  return a.length === b.length && timingSafeEqual(a, b)
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex')
  const h = scryptSync(password, salt, 32).toString('hex')
  return `${salt}:${h}`
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, h] = stored.split(':')
  if (!salt || !h) return false
  const test = scryptSync(password, salt, 32).toString('hex')
  return timingSafeEqual(Buffer.from(test, 'hex'), Buffer.from(h, 'hex'))
}

export function nowIso(): string {
  return new Date().toISOString()
}

/** 把 PG 行里的 timestamptz（Date 对象）统一成 ISO 字符串，避免回写/序列化炸时区。 */
export function isoOf(v: unknown): string {
  if (v instanceof Date) return v.toISOString()
  const s = String(v ?? '')
  return /^[0-9]{4}-/.test(s) ? s : new Date(s).toISOString()
}

export function slugify(name: string): string {
  const base = name.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '-').replace(/^-+|-+$/g, '') || 'p'
  return base + '-' + randomBytes(3).toString('hex')
}

export function inviteCode(): string {
  return randomBytes(8).toString('base64url')
}

/** 触发去重键：source + ext。 */
export function triggerId(projectId: string, source: string, extId: string): string {
  return 'g-' + hashId(projectId, source, extId).slice(0, 20)
}

export function shortId(prefix: string): string {
  return prefix + '-' + randomBytes(6).toString('hex')
}
