<<<<<<< HEAD:lab/run.ts
import { startDatabase } from './database.ts'
import { startApp } from './server.ts'
import { configuredAuth } from './auth-providers.ts'
=======
import { startDatabase } from './database.mjs'
import { startApp } from './server.mjs'
import { configuredAuth } from './auth-providers.mjs'
import { loadEnvFile } from 'node:process'

try {
  loadEnvFile(new URL('../.env.auth', import.meta.url))
} catch (error) {
  if (error.code !== 'ENOENT') throw error
}
>>>>>>> codex/team-dev-setup:lab/run.mjs

const authOptions = configuredAuth(process.env, { googleEnvFile: new URL('../.env', import.meta.url) })
const db = await startDatabase({ persistent: true })
try {
<<<<<<< HEAD:lab/run.ts
  const app = await startApp(db, { port: Number(process.env.MEPT_PORT || 4338), delay: Math.min(5000, Number(process.env.MEPT_DELAY || 0)), authOptions })
=======
  const app = await startApp(db, {
    port: Number(process.env.MEPT_PORT || 4338),
    host: process.env.MEPT_CONTAINER === '1' ? '0.0.0.0' : '127.0.0.1',
    delay: Math.min(5000, Number(process.env.MEPT_DELAY || 0)),
    authOptions: configuredAuth(),
  })
>>>>>>> codex/team-dev-setup:lab/run.mjs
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

