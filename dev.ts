import { fork } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";

async function localApiRunning(origin: string) {
  // Check the actual anonymous route before sending browser traffic to a busy port.
  try {
    const response = await fetch(origin + "/api/admin/session?optional=1", {
      signal: AbortSignal.timeout(3000),
      redirect: "error",
    });
    if (response.status === 200 && (await response.json()) === null) return true;
  } catch (error) {
    const cause = error instanceof Error ? error.cause : null;
    if (cause instanceof Error && "code" in cause && cause.code === "ECONNREFUSED") return false;
  }
  throw new Error(`${origin} ไม่ตอบตามรูปแบบของ Admin API ตรวจสอบ ${origin}/health และโปรเซสที่ใช้พอร์ตนี้`);
}

async function startLocalApi(port: number) {
  const cwd = new URL("../me-prompt-tec/", import.meta.url);
  if (!existsSync(new URL("apps/api/server.ts", cwd))) {
    throw new Error("ไม่พบ ../me-prompt-tec ให้เปิด API แยกหรือกำหนด COMPANY_API_ORIGIN");
  }
  const api = fork("apps/api/server.ts", ["--admin-dev"], {
    cwd,
    execArgv: ["--env-file-if-exists=.env"],
    env: { ...process.env, HOST: "127.0.0.1", PORT: String(port) },
  });
  api.once("exit", (code, signal) => {
    console.error("Admin API หยุดทำงาน", signal ?? code);
    process.exit(code || 1);
  });
  // The child closes its database on IPC disconnect, including when Vite quits.
  const [message] = await once(api, "message", { signal: AbortSignal.timeout(45000) });
  if (message !== "ready") throw new Error("Admin API ยังไม่พร้อม");
}

export async function dev(apiPort = 4319) {
  const infoOnly = process.argv.slice(2).some(arg => ["--help", "-h", "--version", "-v"].includes(arg));
  if (!process.env.COMPANY_API_ORIGIN && !infoOnly) {
    const origin = `http://127.0.0.1:${apiPort}`;
    if (await localApiRunning(origin)) console.log(`ใช้ Admin API ที่เปิดอยู่ ${origin}`);
    else await startLocalApi(apiPort);
    process.env.COMPANY_API_ORIGIN = origin;
  }

  // Keep the normal Vite CLI, including command-line overrides and shortcuts.
  await import(new URL("./node_modules/vite/bin/vite.js", import.meta.url).href);
}

if (import.meta.main) await dev();
