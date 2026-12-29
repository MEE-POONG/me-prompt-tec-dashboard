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

export async function startDatabase({ persistent = false, connectionUrl, websiteUrl, aiExpressUrl }: DatabaseOptions = {}) {
  if (connectionUrl !== undefined && !/^mongodb(?:\+srv)?:\/\/[^/?#\s]+\/mongoDBTEST(?:\?[^\s#]*)?$/.test(connectionUrl)) {
    throw new Error('MEPT_TEST_DATABASE_URL ต้องระบุฐาน mongoDBTEST')
  }
  validateContentUrl(websiteUrl, 'DATABASE_URL')
  if (websiteUrl) validateContentUrl(aiExpressUrl, 'AI_EXPRESS_MONGODB_URL')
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
    let url = connectionUrl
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
    if (connectionUrl) await requireReplicaSet(authClient, 'MEPT_TEST_DATABASE_URL')
    await prisma('db', 'push', '--skip-generate').catch((error: unknown) => {
      if (!connectionUrl) throw error
      throw new Error('เตรียม schema ของ mongoDBTEST ไม่สำเร็จ กรุณาตรวจสิทธิ์จัดการดัชนีและ schema เดิม')
    })
    await authClient.$connect()
    const client = websiteUrl ? connect(websiteUrl) : authClient
    const aiExpressClient = websiteUrl && aiExpressUrl && aiExpressUrl !== websiteUrl ? connect(aiExpressUrl) : client
    if (websiteUrl) await requireReplicaSet(client, 'DATABASE_URL')
    if (aiExpressClient !== client) await requireReplicaSet(aiExpressClient, 'AI_EXPRESS_MONGODB_URL')
    return {
      client, authClient, aiExpressClient, websiteMode: Boolean(websiteUrl),
      models: Prisma.dmmf.datamodel.models.filter(model => !model.name.startsWith('Backoffice')), source, url, stop: dispose,
    }
  } catch (error) {
    await dispose()
    throw error
  }
}

export type Database = Awaited<ReturnType<typeof startDatabase>>
export const workspace = root



