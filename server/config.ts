/** 运行配置：环境变量读取。 */
export interface Config {
  port: number
  databaseUrl: string
  sessionSecret: string
  passIntervalMs: number
  evalTimeoutMs: number
  launchTimeoutMs: number
  quietMinutes: number
  baseUrl: string
}

export function loadConfig(): Config {
  const port = Number(process.env.PORT ?? 8000)
  const databaseUrl = process.env.DATABASE_URL ?? ''
  if (!databaseUrl) throw new Error('DATABASE_URL 未配置')
  return {
    port,
    databaseUrl,
    sessionSecret: process.env.SESSION_SECRET ?? 'superteam-dev-secret',
    passIntervalMs: Number(process.env.PASS_INTERVAL_MS ?? 60_000),
    evalTimeoutMs: Number(process.env.EVAL_TIMEOUT_MS ?? 10 * 60_000),
    launchTimeoutMs: Number(process.env.LAUNCH_TIMEOUT_MS ?? 15 * 60_000),
    quietMinutes: Number(process.env.QUIET_MINUTES ?? 45),
    baseUrl: process.env.BASE_URL ?? '',
  }
}
