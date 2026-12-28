import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { MongoMemoryReplSet } from 'mongodb-memory-server-core'
import type { GeneratedClient } from './database-types.ts'

const root = fileURLToPath(new URL('../', import.meta.url))
const localRequire = createRequire(import.meta.url)
const exec = promisify(execFile)

export async function startDatabase({ persistent = false } = {}) {
  const cli = localRequire.resolve('prisma/build/index.js')
  const windowsEngine = process.platform === 'win32'
    ? join(dirname(createRequire(cli).resolve('@prisma/engines/package.json')), 'query_engine-windows.dll.node')
    : undefined
  const runtime = join(root, '.lab-runtime')
  await mkdir(runtime, { recursive: true })
  const work = await mkdtemp(join(runtime, 'run-'))
  const dbPath = persistent ? join(runtime, 'data', 'mongoDBTEST') : undefined
  let repl: MongoMemoryReplSet | undefined
  const dispose = async () => {
    try { if (repl) await repl.stop({ doCleanup: true }) }
    finally { await rm(work, { recursive: true, force: true, maxRetries: 2, retryDelay: 150 }) }
  }
  try {
    if (dbPath) await mkdir(dbPath, { recursive: true })
    repl = await MongoMemoryReplSet.create({
      binary: { systemBinary: process.env.MEPT_MONGOD, version: '8.0.17', downloadDir: join(runtime, 'mongodb-binaries') },
      replSet: { name: 'meptTest', count: 1, ip: '127.0.0.1', storageEngine: 'wiredTiger' },
      instanceOpts: dbPath ? [{ dbPath, port: 27338 }] : [],
    })
    const url = repl.getUri('mongoDBTEST')
    if (!/^mongodb:\/\/127\.0\.0\.1:\d+\/mongoDBTEST\?replicaSet=meptTest$/.test(url)) throw new Error('ต้องใช้ mongoDBTEST ในเครื่องเท่านั้น')
    const source = await readFile(join(root, 'prisma/mongodb.prisma'), 'utf8')
    const schema = source.replace('provider = "prisma-client-js"', 'provider = "prisma-client-js"\n  output = "./client"')
    const authModels = await readFile(join(root, 'lab/auth-models.prisma'), 'utf8')
    await writeFile(join(work, 'schema.prisma'), schema + '\n' + authModels)
    // Windows locks loaded DLLs until Node exits. Reuse Prisma's installed engine outside the temporary client.
    if (windowsEngine && existsSync(windowsEngine)) process.env.PRISMA_QUERY_ENGINE_LIBRARY ||= windowsEngine
    const env = { ...process.env, DATABASE_URL: url, PRISMA_GENERATE_SKIP_AUTOINSTALL: '1', CHECKPOINT_DISABLE: '1' }
    const prisma = (...args: string[]) => exec(process.execPath, [cli, ...args, '--schema', join(work, 'schema.prisma')], { cwd: work, env })
    await prisma('generate')
    await prisma('db', 'push', '--skip-generate')
    if (windowsEngine) process.env.PRISMA_QUERY_ENGINE_LIBRARY ||= windowsEngine
    const { PrismaClient, Prisma } = createRequire(join(work, 'schema.prisma'))('./client') as GeneratedClient
    const client = new PrismaClient({ datasources: { db: { url } } })
    await client.$connect()
    return {
      client, models: Prisma.dmmf.datamodel.models.filter(model => !model.name.startsWith('Backoffice')), source, url,
      async stop() { try { await client.$disconnect() } finally { await dispose() } },
    }
  } catch (error) {
    await dispose()
    throw error
  }
}

export type Database = Awaited<ReturnType<typeof startDatabase>>
export const workspace = root



