import { execFile } from 'node:child_process'
import { mkdtemp, mkdir, readFile, writeFile, symlink, unlink, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const root = fileURLToPath(new URL('../', import.meta.url))
const existingModules = resolve(root, '../me-prompt-tec/node_modules')
const siteRequire = createRequire(join(existingModules, '../package.json'))
const mongoRequire = createRequire(resolve(root, '../me-team/package.json'))
const exec = promisify(execFile)

export async function startDatabase({ persistent = false } = {}) {
  const runtime = join(root, '.lab-runtime')
  await mkdir(runtime, { recursive: true })
  const work = await mkdtemp(join(runtime, 'run-'))
  const dbPath = persistent ? join(runtime, 'data', 'mongoDBTEST') : undefined
  const binary = process.env.MEPT_MONGOD || join(process.env.USERPROFILE, '.cache/mongodb-binaries/mongod-x64-win32-8.0.17.exe')
  const { MongoMemoryReplSet } = mongoRequire('mongodb-memory-server-core')
  const cli = siteRequire.resolve('prisma/build/index.js')
  let repl
  const dispose = async () => {
    try { if (repl) await repl.stop({ doCleanup: true }) }
    finally {
      try { await unlink(join(work, 'node_modules')) }
      catch (error) { if (error.code !== 'ENOENT') throw error }
      await rm(work, { recursive: true, force: true, maxRetries: 2, retryDelay: 150 })
    }
  }
  try {
    if (dbPath) await mkdir(dbPath, { recursive: true })
    repl = await MongoMemoryReplSet.create({
      binary: { systemBinary: binary, version: '8.0.17' },
      replSet: { name: 'meptTest', count: 1, ip: '127.0.0.1', storageEngine: 'wiredTiger' },
      instanceOpts: dbPath ? [{ dbPath, port: 27338 }] : [],
    })
    const url = repl.getUri('mongoDBTEST')
    if (!/^mongodb:\/\/127\.0\.0\.1:\d+\/mongoDBTEST\?replicaSet=meptTest$/.test(url)) throw new Error('ต้องใช้ mongoDBTEST ในเครื่องเท่านั้น')
    const source = await readFile(join(root, 'prisma/mongodb.prisma'), 'utf8')
    const schema = source.replace('provider = "prisma-client-js"', 'provider = "prisma-client-js"\n  output = "./client"')
    const authModels = await readFile(join(root, 'lab/auth-models.prisma'), 'utf8')
    await writeFile(join(work, 'schema.prisma'), schema + '\n' + authModels)
    await symlink(existingModules, join(work, 'node_modules'), 'junction')
    const env = { ...process.env, DATABASE_URL: url, PRISMA_GENERATE_SKIP_AUTOINSTALL: '1', MONGOMS_RUNTIME_DOWNLOAD: '0', CHECKPOINT_DISABLE: '1' }
    const prisma = (...args) => exec(process.execPath, [cli, ...args, '--schema', join(work, 'schema.prisma')], { cwd: work, env })
    await prisma('generate')
    await prisma('db', 'push', '--skip-generate')
    process.env.PRISMA_QUERY_ENGINE_LIBRARY = join(existingModules, '@prisma', 'engines', 'query_engine-windows.dll.node')
    const { PrismaClient, Prisma } = createRequire(join(work, 'schema.prisma'))('./client')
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

export const workspace = root



