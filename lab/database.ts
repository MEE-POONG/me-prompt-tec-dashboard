import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { MongoMemoryReplSet } from 'mongodb-memory-server-core'
import type { DatabaseClient, GeneratedClient } from './database-types.ts'

const root = fileURLToPath(new URL('../', import.meta.url))
const localRequire = createRequire(import.meta.url)
const exec = promisify(execFile)
export const persistentMongoPort = 27338

type DatabaseOptions = {
  persistent?: boolean
  connectionUrl?: string
  sharedAccounts?: boolean
  websiteUrl?: string
  aiExpressUrl?: string
}

async function requireReplicaSet(client: DatabaseClient, setting: string) {
  const topology = await client.$runCommandRaw({ hello: 1 }).catch(() => {
    throw new Error('เชื่อมต่อ MongoDB ไม่สำเร็จ กรุณาตรวจ ' + setting + ' และสถานะ MongoDB')
  })
  if (!topology || typeof topology !== 'object' ||
      !('setName' in topology && typeof topology.setName === 'string' || 'msg' in topology && topology.msg === 'isdbgrid')) {
    throw new Error(setting + ' ต้องชี้ไปยัง MongoDB ที่รองรับ transaction')
  }
}

function validateContentUrl(url: string | undefined, setting: string) {
  if (url !== undefined && !/^mongodb(?:\+srv)?:\/\/[^/?#\s]+\/[^/?#\s]+(?:\?[^\s#]*)?$/.test(url)) {
    throw new Error(setting + ' ต้องเป็น URL ของ MongoDB ที่ระบุชื่อฐาน')
  }
}

async function ensureSharedAccountIndexes(client: DatabaseClient) {
  await client.$runCommandRaw({
    createIndexes: 'rebuild_backoffice_accounts', indexes: [
      { key: { googleSub: 1 }, name: 'rebuild_backoffice_accounts_googleSub_key', unique: true },
      { key: { status: 1, requestedAt: 1 }, name: 'rebuild_backoffice_accounts_status_requestedAt_idx' },
    ],
  })
  await client.$runCommandRaw({
    createIndexes: 'rebuild_backoffice_sessions', indexes: [
      { key: { email: 1 }, name: 'rebuild_backoffice_sessions_email_idx' },
      { key: { expiresAt: 1 }, name: 'rebuild_backoffice_sessions_expiresAt_idx' },
    ],
  })
  await client.$runCommandRaw({
    createIndexes: 'rebuild_backoffice_audit', indexes: [
      { key: { occurredAt: 1 }, name: 'rebuild_backoffice_audit_occurredAt_idx' },
      { key: { target: 1, occurredAt: 1 }, name: 'rebuild_backoffice_audit_target_occurredAt_idx' },
    ],
  })
  await client.$runCommandRaw({
    createIndexes: 'rebuild_backoffice_password_resets', indexes: [
      { key: { email: 1 }, name: 'rebuild_backoffice_password_resets_email_idx' },
      { key: { expiresAt: 1 }, name: 'rebuild_backoffice_password_resets_expiresAt_idx' },
    ],
  })
}

async function ensurePersonnelIndexes(client: DatabaseClient) {
  await client.$runCommandRaw({ createIndexes: 'rebuild_backoffice_departments', indexes: [
    { key: { nameKey: 1 }, name: 'rebuild_backoffice_departments_nameKey_key', unique: true },
  ] })
  await client.$runCommandRaw({ createIndexes: 'rebuild_backoffice_positions', indexes: [
    { key: { departmentId: 1, nameKey: 1 }, name: 'rebuild_backoffice_positions_departmentId_nameKey_key', unique: true },
  ] })
  await client.$runCommandRaw({ createIndexes: 'rebuild_backoffice_personnel_links', indexes: [
    { key: { assignmentKey: 1 }, name: 'rebuild_backoffice_personnel_links_assignmentKey_key', unique: true },
  ] })
  await client.$runCommandRaw({ createIndexes: 'people', indexes: [
    { key: { positionId: 1 }, name: 'people_positionId_idx' },
  ] })
}

export async function startDatabase({ persistent = false, connectionUrl, sharedAccounts = false, websiteUrl, aiExpressUrl }: DatabaseOptions = {}) {
  if (!sharedAccounts && connectionUrl !== undefined && !/^mongodb(?:\+srv)?:\/\/[^/?#\s]+\/mongoDBTEST(?:\?[^\s#]*)?$/.test(connectionUrl)) {
    throw new Error('MEPT_TEST_DATABASE_URL ต้องระบุฐาน mongoDBTEST')
  }
  validateContentUrl(websiteUrl, 'DATABASE_URL')
  if (websiteUrl) validateContentUrl(aiExpressUrl, 'AI_EXPRESS_MONGODB_URL')
  if (sharedAccounts && !websiteUrl) throw new Error('เมื่อใช้ฐานบัญชีกลาง ต้องระบุ DATABASE_URL ของเว็บไซต์')
  const cli = localRequire.resolve('prisma/build/index.js')
  const windowsEngine = process.platform === 'win32'
    ? join(dirname(createRequire(cli).resolve('@prisma/engines/package.json')), 'query_engine-windows.dll.node')
    : undefined
  const runtime = join(root, '.lab-runtime')
  await mkdir(runtime, { recursive: true })
  const work = await mkdtemp(join(runtime, 'run-'))
  let repl: MongoMemoryReplSet | undefined
  const clients: DatabaseClient[] = []
  const dispose = async () => {
    try { await Promise.allSettled(clients.map(client => client.$disconnect())) }
    finally {
      try { if (repl) await repl.stop({ doCleanup: true }) }
      finally { await rm(work, { recursive: true, force: true, maxRetries: 2, retryDelay: 150 }) }
    }
  }
  try {
    const externalAuthUrl = sharedAccounts ? websiteUrl : connectionUrl
    let url = externalAuthUrl
    if (!url) {
      const dbPath = persistent ? join(runtime, 'data', 'mongoDBTEST') : undefined
      if (dbPath) await mkdir(dbPath, { recursive: true })
      repl = await MongoMemoryReplSet.create({
        binary: { systemBinary: process.env.MEPT_MONGOD, version: '8.0.17', downloadDir: join(runtime, 'mongodb-binaries') },
        replSet: { name: 'meptTest', count: 1, ip: '127.0.0.1', storageEngine: 'wiredTiger' },
        instanceOpts: dbPath ? [{ dbPath, port: persistentMongoPort }] : [],
      })
      url = repl.getUri('mongoDBTEST')
      if (!/^mongodb:\/\/127\.0\.0\.1:\d+\/mongoDBTEST\?replicaSet=meptTest$/.test(url)) throw new Error('ต้องใช้ mongoDBTEST ในเครื่องเท่านั้น')
    }
    const source = await readFile(join(root, 'prisma/mongodb.prisma'), 'utf8')
    const schema = source.replace('provider = "prisma-client-js"', 'provider = "prisma-client-js"\n  output = "./client"')
    const authModels = await readFile(join(root, 'lab/auth-models.prisma'), 'utf8')
    await writeFile(join(work, 'schema.prisma'), schema + '\n' + authModels)
    // Windows locks loaded DLLs until Node exits. Reuse Prisma's installed engine outside the temporary client.
    if (windowsEngine && existsSync(windowsEngine)) process.env.PRISMA_QUERY_ENGINE_LIBRARY ||= windowsEngine
    const env = { ...process.env, DATABASE_URL: url, PRISMA_GENERATE_SKIP_AUTOINSTALL: '1', CHECKPOINT_DISABLE: '1' }
    const prisma = (...args: string[]) => exec(process.execPath, [cli, ...args, '--schema', join(work, 'schema.prisma')], { cwd: work, env })
    await prisma('generate')
    if (windowsEngine) process.env.PRISMA_QUERY_ENGINE_LIBRARY ||= windowsEngine
    const { PrismaClient, Prisma } = createRequire(join(work, 'schema.prisma'))('./client') as GeneratedClient
    const connect = (uri: string) => {
      const client = new PrismaClient({ datasources: { db: { url: uri } } })
      clients.push(client)
      return client
    }
    const authClient = connect(url)
    const authSetting = sharedAccounts ? 'DATABASE_URL' : 'MEPT_TEST_DATABASE_URL'
    if (externalAuthUrl) await requireReplicaSet(authClient, authSetting)
    if (sharedAccounts) {
      await ensureSharedAccountIndexes(authClient).catch(() => {
        throw new Error('เตรียมดัชนีบัญชีกลางไม่สำเร็จ กรุณาตรวจสิทธิ์จัดการดัชนีของ DATABASE_URL')
      })
    } else {
      await prisma('db', 'push', '--skip-generate').catch((error: unknown) => {
        if (!connectionUrl) throw error
        throw new Error('เตรียม schema ของ mongoDBTEST ไม่สำเร็จ กรุณาตรวจสิทธิ์จัดการดัชนีและ schema เดิม')
      })
    }
    await authClient.$connect()
    const client = websiteUrl && websiteUrl !== url ? connect(websiteUrl) : authClient
    const aiExpressClient = websiteUrl && aiExpressUrl && aiExpressUrl !== websiteUrl ? connect(aiExpressUrl) : client
    if (client !== authClient) await requireReplicaSet(client, 'DATABASE_URL')
    if (sharedAccounts || client !== authClient) await ensurePersonnelIndexes(client).catch(() => {
      throw new Error('เตรียมดัชนีแผนกและตำแหน่งไม่สำเร็จ กรุณาตรวจสิทธิ์จัดการดัชนีของ DATABASE_URL')
    })
    if (aiExpressClient !== client) await requireReplicaSet(aiExpressClient, 'AI_EXPRESS_MONGODB_URL')
    return {
      client, authClient, aiExpressClient, websiteMode: Boolean(websiteUrl), sharedAccounts,
      ephemeral: !persistent && !connectionUrl && !websiteUrl,
      models: Prisma.dmmf.datamodel.models.filter(model => !model.name.startsWith('Backoffice')), source, url, stop: dispose,
    }
  } catch (error) {
    await dispose()
    throw error
  }
}

export type Database = Awaited<ReturnType<typeof startDatabase>>
export const workspace = root



