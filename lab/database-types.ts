import type { DMMF } from '@prisma/client/runtime/library'
import type { RecordData, Role } from './ui/contracts.ts'

export type BackofficeAccount = {
  email: string
  googleSub: string
  role: Role
  status: string
  firstName: string
  lastName: string
  passwordHash: string | null
  onboardingRequired: boolean
  temporaryUntil: Date | null
  revision: number
  requestedAt: Date
  approvalMail: string
  mailLease: string
  mailClaimedAt: Date | null
  lastLoginAt: Date | null
  permissionProfile: string | null
  notificationsSeenAt: Date | null
}

export type StoredProfile = { id: string; name: string; baseRole: string; grants: unknown; revision: number }
type StoredPreference = { id: string; values: unknown; revision: number }
type StoredAudit = { id: string; actor: string; target: string; action: string; occurredAt: Date; detail: string }
type AccessSession = { digest: string; email: string; accountRevision: number; expiresAt: Date }
type Query = { where?: RecordData; select?: RecordData; orderBy?: RecordData | RecordData[]; skip?: number; take?: number }

export type Collection<Row> = {
  aggregateRaw(query: { pipeline: RecordData[] }): Promise<unknown>
  findUnique(query: Query): Promise<Row | null>
  findFirst(query: Query): Promise<Row | null>
  findMany(query: Query): Promise<Row[]>
  count(query: Query): Promise<number>
  create(query: Query & { data: RecordData }): Promise<Row>
  update(query: Query & { data: RecordData }): Promise<Row>
  upsert(query: Query & { update: RecordData; create: RecordData }): Promise<Row>
  updateMany(query: Query & { data: RecordData }): Promise<{ count: number }>
  delete(query: Query): Promise<Row>
  deleteMany(query: Query): Promise<{ count: number }>
}

export type DatabaseTransaction = {
  backofficeAccount: Collection<BackofficeAccount>
  backofficeAccessSession: Collection<AccessSession>
  backofficePermissionProfile: Collection<StoredProfile>
  backofficePreference: Collection<StoredPreference>
  backofficeAudit: Collection<StoredAudit>
}

export type DatabaseClient = DatabaseTransaction & {
  $connect(): Promise<void>
  $disconnect(): Promise<void>
  $transaction<T>(action: (client: DatabaseTransaction) => Promise<T>): Promise<T>
  $runCommandRaw(command: RecordData): Promise<unknown>
}

// The lab generates its Prisma client into a temporary folder at startup.
export type GeneratedClient = {
  Prisma: { dmmf: { datamodel: DMMF.Datamodel } }
  PrismaClient: new (options: { datasources: { db: { url: string } } }) => DatabaseClient
}
