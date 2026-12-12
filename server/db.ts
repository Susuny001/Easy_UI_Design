/** pg 连接池与事务工具。池上限 3（Neon 免费套餐友好），空闲即归还。 */
import pg from 'pg'

export type Pool = pg.Pool
export type Tx = pg.PoolClient

export interface Db {
  pool: Pool
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>
  tx<T>(fn: (tx: Tx) => Promise<T>): Promise<T>
}

export function createDb(databaseUrl: string): Db {
  const pool = new pg.Pool({
    connectionString: databaseUrl,
    max: 3,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    statement_timeout: 15_000,
  })
  pool.on('error', err => console.error('[db] idle error', err.message))
  const query = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> => {
    const res = await pool.query(sql, params)
    return res.rows as T[]
  }
  const tx = async <T>(fn: (tx: Tx) => Promise<T>): Promise<T> => {
    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      const out = await fn(client)
      await client.query('COMMIT')
      return out
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {})
      throw err
    } finally {
      client.release()
    }
  }
  return { pool, query, tx }
}
