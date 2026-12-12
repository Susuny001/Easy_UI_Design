/** 清理全部测试账号（@test.dev / @t.dev）及其名下项目；保留真实用户。 */
import { createDb } from '../dist/db.js'
const db = createDb(process.env.DATABASE_URL)
try {
  const testUsers = await db.query(
    `SELECT id, email, name FROM users WHERE email LIKE '%@test.dev' OR email LIKE '%@t.dev'`)
  console.log('待删除测试账号:', testUsers.length)
  let projects = 0
  for (const u of testUsers) {
    const uid = String(u.id)
    await db.tx(async tx => {
      const owned = await tx.query(`SELECT count(*)::int AS c FROM projects WHERE owner_id = $1`, [uid])
      projects += Number(owned.rows[0].c)
      await tx.query(`DELETE FROM invites WHERE created_by = $1`, [uid])
      await tx.query(`UPDATE agents SET created_by = NULL WHERE created_by = $1`, [uid])
      await tx.query(`DELETE FROM login_sessions WHERE user_id = $1`, [uid])
      await tx.query(`DELETE FROM members WHERE user_id = $1`, [uid])
      await tx.query(`DELETE FROM projects WHERE owner_id = $1`, [uid]) // 级联工单/线程/触发/effects/outbox/events/kv/agents
      await tx.query(`DELETE FROM users WHERE id = $1`, [uid])
    })
  }
  console.log('级联删除的测试项目:', projects)
  // 残余孤儿检查（应为 0）
  const orphans = await db.query(`
    SELECT
      (SELECT count(*)::int FROM members m LEFT JOIN users u ON u.id = m.user_id WHERE m.user_id IS NOT NULL AND u.id IS NULL) AS orphan_members,
      (SELECT count(*)::int FROM projects p LEFT JOIN users u ON u.id = p.owner_id WHERE u.id IS NULL) AS orphan_projects`)
  const o = orphans[0]
  console.log('孤儿成员:', Number(o.orphan_members), '| 孤儿项目:', Number(o.orphan_projects))
  if (Number(o.orphan_members) > 0) await db.query(`DELETE FROM members m WHERE m.user_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM users u WHERE u.id = m.user_id)`)
  if (Number(o.orphan_projects) > 0) await db.query(`DELETE FROM projects p WHERE NOT EXISTS (SELECT 1 FROM users u WHERE u.id = p.owner_id)`)
  const final = await db.query(`SELECT email, name FROM users`)
  const finalProjects = await db.query(`SELECT p.name, u.email AS owner FROM projects p JOIN users u ON u.id = p.owner_id`)
  console.log('清理后账号:', final.length, '→', final.map(u => u.email).join(', '))
  console.log('清理后项目:', finalProjects.length, '→', finalProjects.map(p => p.name).join('、'))
} finally {
  await db.pool.end()
}
