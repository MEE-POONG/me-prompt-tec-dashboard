import { readFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { loadEnvFile } from 'node:process'
import { parseEnv } from 'node:util'
import { persistentMongoPort, startDatabase } from './database.ts'
import { startApp } from './server.ts'
import { configuredAuth } from './auth-providers.ts'
import { resourceImages } from './resource-images.ts'

const demo = process.argv.includes('--demo')
try {
  if (!demo) loadEnvFile(new URL('../.env.auth', import.meta.url))
} catch (error) {
  if (!(error instanceof Error) || !('code' in error) || error.code !== 'ENOENT') throw error
}

const port = Number(process.env.MEPT_PORT || (demo ? 10004 : 10003))
const host = !demo && process.env.MEPT_CONTAINER === '1' ? '0.0.0.0' : '127.0.0.1'
const testMode = demo || process.argv.includes('--test')
const connectionUrl = demo ? undefined : process.env.MEPT_TEST_DATABASE_URL?.trim() || undefined
const sharedAccounts = !testMode && process.env.MEPT_SHARED_ACCOUNTS === '1'
const appPortBusy = `พอร์ตหลังบ้าน ${port} กำลังถูกใช้งาน หากเปิด MEPT อยู่แล้ว ให้ใช้ http://localhost:${port}/ หรือกด Ctrl+C ในเทอร์มินัลเดิมก่อนเปิดใหม่`
const databasePortBusy = `พอร์ต MongoDB ${persistentMongoPort} กำลังถูกใช้งาน ให้ตรวจว่าเปิด MEPT หรือ MongoDB ค้างอยู่หรือไม่`
const databasePathBusy = 'โฟลเดอร์ .lab-runtime/data/mongoDBTEST ถูกใช้งานอยู่ ให้ปิดตัวที่ใช้ฐานนี้ก่อนเปิด MEPT ใหม่'

class PortConflict extends Error {}

function readEnv(file: URL) {
  try { return parseEnv(readFileSync(file, 'utf8')) }
  catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return {}
    throw error
  }
}

function isAddressInUse(error: unknown) {
  return error instanceof Error && 'code' in error && error.code === 'EADDRINUSE'
}

function checkPort(port: number, host: string, message: string) {
  const probe = createServer()
  return new Promise<void>((resolve, reject) => {
    probe.once('error', error => reject(isAddressInUse(error) ? new PortConflict(message) : error))
    probe.listen(port, host, () => probe.close(error => error ? reject(error) : resolve()))
  })
}

try {
  await checkPort(port, host, appPortBusy)
  if (!demo && !connectionUrl && !sharedAccounts) await checkPort(persistentMongoPort, '127.0.0.1', databasePortBusy)

  const dashboardEnv = new URL('../.env', import.meta.url)
  const websiteEnv = new URL('../../me-prompt-tec/.env', import.meta.url)
  const settings = demo ? {} as NodeJS.ProcessEnv : { ...readEnv(dashboardEnv), ...readEnv(websiteEnv), ...process.env }
  const websiteUrl = testMode ? undefined : settings.DATABASE_URL?.trim() || undefined
  const aiExpressUrl = settings.AI_EXPRESS_MONGODB_URL?.trim() || undefined
  const authEnv = sharedAccounts ? { ...process.env, ADMIN_EMAIL: settings.ADMIN_EMAIL } : process.env
  const authOptions = demo ? undefined : configuredAuth(authEnv, { googleEnvFile: dashboardEnv })
  const db = await startDatabase({ persistent: !demo, connectionUrl, sharedAccounts, websiteUrl, aiExpressUrl })
  try {
    const app = await startApp(db, {
      port, host, demo,
      delay: Math.min(5000, Number(process.env.MEPT_DELAY || 0)),
      authOptions,
      resource: resourceImages(demo ? {} : testMode ? process.env : settings),
    })
    console.log(demo ? 'MEPT-REBUILD · ข้อมูลตัวอย่างใน MongoDB ชั่วคราว' :
      db.websiteMode ? 'MEPT-REBUILD · MongoDB เว็บไซต์' : 'MEPT-REBUILD v1 · mongoDBTEST')
    console.log(app.url)
    let closing = false
    async function stop() {
      if (closing) return
      closing = true
      try { await app.stop() } finally { await db.stop() }
    }
    process.on('SIGINT', stop)
    process.on('SIGTERM', stop)
  } catch (error) {
    await db.stop()
    throw error
  }
} catch (error) {
  if (error instanceof PortConflict) console.error(error.message)
  else if (isAddressInUse(error)) console.error(appPortBusy)
  else if (error instanceof Error && error.message.includes('DBPathInUse')) console.error(databasePathBusy)
  else throw error
  process.exitCode = 1
}

