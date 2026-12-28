import { startDatabase } from './database.mjs'
import { startApp } from './server.mjs'
import { configuredAuth } from './auth-providers.mjs'

const authOptions = configuredAuth(process.env, { googleEnvFile: new URL('../.env', import.meta.url) })
const db = await startDatabase({ persistent: true })
try {
  const app = await startApp(db, { port: Number(process.env.MEPT_PORT || 4338), delay: Math.min(5000, Number(process.env.MEPT_DELAY || 0)), authOptions })
  console.log('MEPT-REBUILD v1 · mongoDBTEST')
  console.log(app.url)
  let closing = false
  async function stop() {
    if (closing) return
    closing = true
    await app.stop()
    await db.stop()
  }
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)
} catch (error) {
  await db.stop()
  throw error
}

