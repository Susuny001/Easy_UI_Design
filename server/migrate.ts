/** 独立迁移入口：node dist/server/migrate.js（server/index.ts 启动时也会自动执行幂等迁移）。 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadConfig } from './config.js'
import { createDb } from './db.js'

const here = dirname(fileURLToPath(import.meta.url))

async function main(): Promise<void> {
  const cfg = loadConfig()
  const db = createDb(cfg.databaseUrl)
  const sql = readFileSync(join(here, '..', 'db', '0001_init.sql'), 'utf8')
  await db.query(sql)
  console.log('[migrate] 完成（幂等，可重复执行）')
  await db.pool.end()
}

void main().catch(err => { console.error(err); process.exit(1) })
