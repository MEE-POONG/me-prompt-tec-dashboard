import { randomUUID } from 'node:crypto'
import type { DatabaseTransaction } from './database-types.ts'

export function audit(db: DatabaseTransaction, actor: string, action: string, target = '', detail = '') {
  return db.backofficeAudit.create({ data: { id: randomUUID(), actor, target, action, detail } })
}
